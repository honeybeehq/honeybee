import { nativeNodeEnv } from "./runtimeEnvironment.ts";
export { nativeNodeEnv, withoutInspectorArgs } from "./runtimeEnvironment.ts";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { accessSync, closeSync, constants, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";

export interface NodePin {
  path: string;
  version: string;
  sha256: string;
}

export function nodePinFile(dataDir: string): string {
  return join(resolve(dataDir, ".."), "node-runtime.json");
}

const probedNodes = new Map<string, { identity: string; pin: NodePin }>();

function fileIdentity(path: string): string {
  const stat = statSync(path, { bigint: true });
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs, stat.mode].join(":");
}

/** Wall-clock bound for one `HIVE_NODE_PATH --eval` identity probe. */
export const NODE_PROBE_TIMEOUT_MS = 5000;

export interface NodeProbeOptions {
  /** Identity probe subprocess timeout; tests shorten it. */
  timeoutMs?: number;
}

/**
 * Closed classification of a failed Node pin check.
 * - `transient`: the host could not run the probe right now (resource errno,
 *   timeout, or a kill/abort signal). The same binary may pass a moment later,
 *   so the daemon retries and then exits non-zero for the service manager to
 *   restart it; it never persists a hold for these.
 * - `permanent`: the selected interpreter is not the recorded native Node pin
 *   (missing, not executable, Electron, wrong identity, version/sha drift,
 *   corrupt pin record, deterministic non-zero exit). Only these hold.
 */
export type NodeCheckClassification = "transient" | "permanent";

/** Machine-readable evidence of a failed Node pin check (log + hold/status files). */
export interface NodeCheckFailure {
  classification: NodeCheckClassification;
  message: string;
  /** Present for identity-probe subprocess failures. */
  stage?: "spawn";
  code?: string;
  errno?: number;
  syscall?: string;
  exitStatus?: number | null;
  signal?: string | null;
  timedOut?: boolean;
  timeoutMs?: number;
  stderr?: string;
  stdout?: string;
}

/** Resource exhaustion or interruption: the host, not the interpreter, failed. */
const TRANSIENT_ERRNO = new Set(["ETIMEDOUT", "ENOMEM", "EAGAIN", "EWOULDBLOCK", "EINTR", "EMFILE", "ENFILE", "EBUSY", "ETXTBSY"]);
/** Externally delivered or resource-abort signals (OOM killer, timeout, V8 allocation abort). Fault signals stay permanent. */
const TRANSIENT_SIGNALS = new Set(["SIGKILL", "SIGTERM", "SIGINT", "SIGHUP", "SIGQUIT", "SIGABRT", "SIGTRAP", "SIGXCPU"]);
const TRANSIENT_STDERR = /out of memory|cannot allocate memory|std::bad_alloc|allocation failed|resource temporarily unavailable|pthread_create/i;
const PROBE_OUTPUT_CLIP = 512;

function clipOutput(value: unknown): string | undefined {
  const text = typeof value === "string" ? value : Buffer.isBuffer(value) ? value.toString("utf8") : "";
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  return trimmed.length > PROBE_OUTPUT_CLIP ? `${trimmed.slice(0, PROBE_OUTPUT_CLIP)}…` : trimmed;
}

function errnoCode(error: unknown): string | undefined {
  return error !== null && typeof error === "object" && "code" in error && typeof error.code === "string" ? error.code : undefined;
}

/** A failed identity probe, carrying the subprocess evidence instead of discarding it. */
export class NodeProbeError extends Error {
  readonly failure: NodeCheckFailure;
  constructor(failure: Omit<NodeCheckFailure, "message">, path: string) {
    const facts = [
      failure.timedOut ? `timed out after ${failure.timeoutMs}ms` : null,
      failure.code ? `code ${failure.code}${failure.errno !== undefined ? ` (errno ${failure.errno})` : ""}` : null,
      failure.exitStatus != null ? `exit status ${failure.exitStatus}` : null,
      failure.signal ? `signal ${failure.signal}` : null,
      failure.stderr ? `stderr ${JSON.stringify(failure.stderr)}` : null,
      failure.stdout ? `stdout ${JSON.stringify(failure.stdout)}` : null,
    ].filter((fact): fact is string => fact !== null);
    const tail = failure.classification === "transient"
      ? "transient host failure; the same executable may pass on retry"
      : "a native Node executable is required";
    const message = `HIVE_NODE_PATH identity probe failed for ${path} (${facts.join("; ") || "no diagnostic"}): ${tail}`;
    super(message);
    this.name = "NodeProbeError";
    this.failure = { ...failure, message };
  }
}

/** Translate an execFileSync failure into classified, preserved evidence. */
export function nodeProbeFailure(error: unknown, timeoutMs: number): Omit<NodeCheckFailure, "message"> {
  const e = (error ?? {}) as { code?: unknown; errno?: unknown; syscall?: unknown; status?: unknown; signal?: unknown; stderr?: unknown; stdout?: unknown };
  const code = errnoCode(e);
  const signal = typeof e.signal === "string" ? e.signal : null;
  const exitStatus = typeof e.status === "number" ? e.status : null;
  const stderr = clipOutput(e.stderr);
  const timedOut = code === "ETIMEDOUT";
  const transient = code !== undefined ? TRANSIENT_ERRNO.has(code)
    : (signal !== null && TRANSIENT_SIGNALS.has(signal)) || (stderr !== undefined && TRANSIENT_STDERR.test(stderr));
  return {
    classification: transient ? "transient" : "permanent",
    stage: "spawn",
    ...(code ? { code } : {}),
    ...(typeof e.errno === "number" ? { errno: e.errno } : {}),
    ...(typeof e.syscall === "string" ? { syscall: e.syscall } : {}),
    exitStatus,
    signal,
    ...(timedOut ? { timedOut, timeoutMs } : {}),
    ...(stderr ? { stderr } : {}),
    ...(clipOutput(e.stdout) ? { stdout: clipOutput(e.stdout) } : {}),
  };
}

/** Classify any Node pin check error; resource errno from fs calls is transient too. */
export function nodeCheckFailure(error: unknown): NodeCheckFailure {
  if (error instanceof NodeProbeError) return error.failure;
  const message = error instanceof Error ? error.message : String(error);
  const code = errnoCode(error);
  const e = error as { errno?: unknown; syscall?: unknown } | null;
  return {
    classification: code !== undefined && TRANSIENT_ERRNO.has(code) ? "transient" : "permanent",
    message,
    ...(code ? { code } : {}),
    ...(e && typeof e.errno === "number" ? { errno: e.errno } : {}),
    ...(e && typeof e.syscall === "string" ? { syscall: e.syscall } : {}),
  };
}

export function probeNativeNode(path: string, options: NodeProbeOptions = {}): NodePin {
  if (!isAbsolute(path) || /\.app[/\\]Contents[/\\]MacOS[/\\]/i.test(path)) throw new Error("HIVE_NODE_PATH must be an absolute native Node executable, never Electron");
  const real = realpathSync(path);
  if (/\.app[/\\]Contents[/\\]MacOS[/\\]/i.test(real)) throw new Error("HIVE_NODE_PATH refuses an Electron app executable");
  accessSync(real, constants.X_OK);
  const identity = fileIdentity(real);
  const probed = probedNodes.get(real);
  if (probed?.identity === identity) return { ...probed.pin };
  const pin = probeNodeExecutable(real, options.timeoutMs ?? NODE_PROBE_TIMEOUT_MS);
  if (fileIdentity(real) === identity) probedNodes.set(real, { identity, pin });
  return { ...pin };
}

function probeNodeExecutable(real: string, timeoutMs: number): NodePin {
  const sha256 = createHash("sha256").update(readFileSync(real)).digest("hex");
  let output: string;
  try {
    output = execFileSync(real, ["--eval", "process.stdout.write(JSON.stringify({node:process.versions.node,electron:process.versions.electron,execPath:process.execPath}))"], {
      env: nativeNodeEnv(), timeout: timeoutMs, maxBuffer: 4096, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) { throw new NodeProbeError(nodeProbeFailure(error, timeoutMs), real); }
  let identity: { node?: unknown; electron?: unknown; execPath?: unknown };
  try { identity = JSON.parse(output); }
  catch { throw new NodeProbeError({ classification: "permanent", stage: "spawn", exitStatus: 0, signal: null, ...(clipOutput(output) ? { stdout: clipOutput(output) } : {}) }, real); }
  if (identity.electron !== undefined || typeof identity.node !== "string" || !/^\d+\.\d+\.\d+$/.test(identity.node)
    || typeof identity.execPath !== "string" || realpathSync(identity.execPath) !== real) throw new Error("HIVE_NODE_PATH identity probe refused Electron or an invalid Node identity");
  return { path: real, version: identity.node, sha256 };
}

function checkPin(value: unknown): NodePin {
  if (value == null || typeof value !== "object" || !("path" in value) || !("version" in value) || !("sha256" in value)
    || typeof value.path !== "string" || !isAbsolute(value.path) || typeof value.version !== "string"
    || !/^\d+\.\d+\.\d+$/.test(value.version) || typeof value.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(value.sha256)) throw new Error("invalid persisted Honeybee Node pin");
  return { path: value.path, version: value.version, sha256: value.sha256 };
}

export function resolveNodePin(dataDir: string, env: NodeJS.ProcessEnv = process.env, interpreter?: string, allowMigration = false, options: NodeProbeOptions = {}): NodePin {
  const file = nodePinFile(dataDir);
  const recorded = existsSync(file) ? checkPin(JSON.parse(readFileSync(file, "utf8"))) : undefined;
  const selected = interpreter ?? env.HIVE_NODE_PATH ?? recorded?.path;
  if (!selected) throw new Error("HIVE_NODE_PATH required: supply an absolute managed, versioned native Node executable before installing or deploying Honeybee");
  const migrationRequested = allowMigration && env.HIVE_NODE_PATH !== undefined && env.HIVE_NODE_PATH !== recorded?.path;
  const pin = probeNativeNode(selected, options);
  const migrationPath = migrationRequested ? (env.HIVE_NODE_PATH === selected ? pin.path : probeNativeNode(env.HIVE_NODE_PATH!, options).path) : undefined;
  const migrating = migrationRequested && (!recorded || migrationPath !== recorded.path);
  const expected = recorded && !migrating ? recorded : undefined;
  if (migrationRequested && migrationPath !== pin.path) throw new Error("HIVE_NODE_PATH and service interpreter must select the same native Node pin");
  if ((expected && (expected.path !== pin.path || expected.version !== pin.version || expected.sha256 !== pin.sha256))
    || (env.HIVE_NODE_VERSION && env.HIVE_NODE_VERSION !== pin.version)
    || (env.HIVE_NODE_SHA256 && env.HIVE_NODE_SHA256 !== pin.sha256)) throw new Error("Honeybee Node pin identity drift: path, version or sha256 differs from the recorded pin");
  return pin;
}

export function writeNodeRuntimeState(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}`;
  const fd = openSync(temporary, "wx", 0o600);
  try { writeFileSync(fd, JSON.stringify(value) + "\n"); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(temporary, file);
  const directory = openSync(dirname(file), "r");
  try { fsyncSync(directory); } finally { closeSync(directory); }
}

export function persistNodePin(dataDir: string, pin: NodePin): void {
  writeNodeRuntimeState(nodePinFile(dataDir), pin);
}

/** Persisted permanent hold: exists only while the daemon refuses to start until an operator repairs the pin. */
export function nodeRepairFile(dataDir: string): string {
  return join(dirname(nodePinFile(dataDir)), "node-runtime-held.json");
}

export function readNodeRepair(dataDir: string): unknown {
  const file = nodeRepairFile(dataDir);
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
}

/**
 * Last transient startup probe failure. Diagnostic only: it never blocks a
 * start, and the next successful check removes it.
 */
export function nodeProbeFailureFile(dataDir: string): string {
  return join(dirname(nodePinFile(dataDir)), "node-runtime-probe-failure.json");
}

export function readNodeProbeFailure(dataDir: string): unknown {
  const file = nodeProbeFailureFile(dataDir);
  try { return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null; } catch { return null; }
}

export type DaemonNodeCheck =
  | { state: "ready"; pin: NodePin }
  | { state: "held"; detail: string; failure: NodeCheckFailure }
  | { state: "transient"; detail: string; failure: NodeCheckFailure };

/**
 * Check the recorded Node pin (and, for the daemon itself, the running
 * interpreter). `ready` clears hold and probe-failure records; a permanent
 * failure persists the hold with its preserved evidence; a transient failure
 * writes nothing, so it can never brick later service-manager restarts.
 */
export function checkDaemonNode(dataDir: string, actualProcess = false, options: NodeProbeOptions = {}): DaemonNodeCheck {
  try {
    const pin = resolveNodePin(dataDir, process.env, undefined, false, options);
    if (actualProcess && (process.versions.electron || realpathSync(process.execPath) !== pin.path || process.versions.node !== pin.version)) throw new Error("running daemon interpreter differs from the recorded native Node pin");
    rmSync(nodeRepairFile(dataDir), { force: true });
    rmSync(nodeProbeFailureFile(dataDir), { force: true });
    return { state: "ready", pin };
  } catch (error) {
    const failure = nodeCheckFailure(error);
    if (failure.classification === "transient") return { state: "transient", detail: failure.message, failure };
    writeNodeRuntimeState(nodeRepairFile(dataDir), { state: "held", reason: "node_pin_invalid", detail: failure.message, failure, at: new Date().toISOString() });
    return { state: "held", detail: failure.message, failure };
  }
}

export function nodePinEnv(pin: NodePin): Record<string, string> {
  return { HIVE_NODE_PATH: pin.path, HIVE_NODE_VERSION: pin.version, HIVE_NODE_SHA256: pin.sha256 };
}

export function childNodePath(): string {
  const env = process.env;
  const dataDir = env.HIVE_V2_DATA_DIR ?? join(env.HIVE_STORE_ROOT ?? join(homedir(), ".hive"), "v2");
  if (env.HIVE_NODE_PATH || env.HIVE_NODE_VERSION || env.HIVE_NODE_SHA256 || existsSync(nodePinFile(dataDir))) {
    return resolveNodePin(dataDir).path;
  }
  if (process.versions.electron) throw new Error("HIVE_NODE_PATH required: Electron cannot launch Honeybee Node children");
  return realpathSync(process.execPath);
}

