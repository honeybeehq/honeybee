/**
 * agy (Google Antigravity CLI) quota probe. `agy acp` has no quota RPC, but
 * agy >= 1.5.21 answers the `/usage` slash command in print mode with
 * structured JSON and without a model turn (`num_turns: 0`, no tokens):
 *
 *   agy -p /usage --output-format json
 *
 * The probe runs in the account home exactly like Honeybee's other agy
 * account work (the sign-in check, the token refresh): the caller passes the
 * account's home env (`HOME=<account home>`, competing Google keys blanked),
 * and this module forces `AGY_CLI_DISABLE_AUTO_UPDATE=true` and
 * `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` on top, so agy reads only that
 * account's sign-in and never updates itself.
 *
 * An older agy would treat `/usage` as an ordinary prompt and spend a turn,
 * so the binary's own `--version` gates the run. Errors never carry agy's
 * output: they are fixed sentences plus an exit code.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { statSync } from "node:fs";
import { tmpdir } from "node:os";
import type { PutAccountLimitsInput } from "../../core/src/index.ts";
import { resolveExecutable } from "../../core/src/index.ts";

/** The first agy that answers `/usage` without a model turn. */
export const AGY_USAGE_MIN_VERSION: readonly [number, number, number] = [1, 5, 21];
export const AGY_USAGE_ARGS: readonly string[] = ["-p", "/usage", "--output-format", "json"];
/** The env every agy usage probe runs with, whatever the caller passed. */
export const AGY_USAGE_FORCED_ENV: Readonly<Record<string, string>> = Object.freeze({
  AGY_CLI_DISABLE_AUTO_UPDATE: "true",
  AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1",
});
const VERSION_TIMEOUT_MS = 5_000;
const MAX_OUTPUT_BYTES = 1 << 20;
const WINDOW_MINUTES: Readonly<Record<string, number>> = { "5h": 300, weekly: 10_080 };
/** Matches the sign-in check's signed-out wording. */
/**
 * Explicit signed-out signals only: a background sweep must not flip a healthy
 * account to auth_needed on prose such as "sign in to upgrade".
 */
const SIGNED_OUT = /\bnot (?:signed|logged) in\b|\bplease (?:sign|log) in\b|\b(?:sign[- ]in|login|log[- ]in) (?:is )?required\b|\bUNAUTHENTICATED\b|\binvalid_grant\b/i;
const SIGNED_OUT_MESSAGE = "agy reports this account is signed out; sign in again";

export type AgyUsageProbe = (env: Record<string, string>) => Promise<PutAccountLimitsInput>;

type ProviderWindow = NonNullable<PutAccountLimitsInput["weekly"]>;
type DisplayWindow = NonNullable<PutAccountLimitsInput["displayWindows"]>[number];

function unreadable(reason: NonNullable<PutAccountLimitsInput["unreadableReason"]>, error: string): PutAccountLimitsInput {
  return { readable: false, unreadableReason: reason, error };
}

/** `remaining_fraction` → used percent: clamped to [0, 1], float noise rounded off (4 decimals). */
export function agyUsedPercent(remainingFraction: number): number {
  const remaining = Math.min(1, Math.max(0, remainingFraction));
  return Math.round((1 - remaining) * 100 * 10_000) / 10_000;
}

/** An RFC 3339 reset time → epoch ms; the epoch (agy's "no reset") or anything unparseable or non-positive → null. */
export function agyResetsAt(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const at = Date.parse(value);
  return Number.isFinite(at) && at > 0 ? at : null;
}

function bucketLabel(groupName: string, window: string): string {
  const family = /gemini/i.test(groupName) ? "gemini" : "third-party";
  return `${family} ${window}`;
}

function jsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  const candidates = [trimmed];
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start > 0 && end > start) candidates.push(trimmed.slice(start, end + 1));
  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate) as unknown;
      if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
    } catch {
      // try the next candidate
    }
  }
  return null;
}

/**
 * Parse `agy -p /usage --output-format json`. The Gemini buckets are the
 * routing windows (`gemini-5h` → fiveHour, `gemini-weekly` → weekly); every
 * bucket, Gemini and third-party, is a display window keyed by agy's id.
 */
export function parseAgyUsage(stdout: string): PutAccountLimitsInput {
  const body = jsonObject(stdout);
  if (!body) return unreadable("provider_error", "agy /usage output is not JSON");
  if (typeof body.num_turns === "number" && body.num_turns > 0) {
    return unreadable("unsupported", "this agy ran /usage as a model turn; it has no usage command");
  }
  if (body.status !== "SUCCESS") {
    if (SIGNED_OUT.test(stdout)) return unreadable("auth_failed", SIGNED_OUT_MESSAGE);
    const status = typeof body.status === "string" && /^[A-Z_]{1,40}$/.test(body.status) ? ` (status ${body.status})` : "";
    return unreadable("provider_error", `agy /usage did not succeed${status}`);
  }
  const command = body.command as { name?: unknown; data?: { groups?: unknown } } | undefined;
  if (!command || command.name !== "usage" || !command.data || !Array.isArray(command.data.groups)) {
    return unreadable("unsupported", "this agy has no /usage quota data");
  }
  const displayWindows: DisplayWindow[] = [];
  let fiveHour: ProviderWindow | undefined;
  let weekly: ProviderWindow | undefined;
  for (const group of command.data.groups as Array<{ name?: unknown; buckets?: unknown }>) {
    if (!group || typeof group !== "object" || !Array.isArray(group.buckets)) continue;
    const groupName = typeof group.name === "string" ? group.name : "";
    for (const bucket of group.buckets as Array<Record<string, unknown>>) {
      if (!bucket || typeof bucket !== "object") continue;
      const id = typeof bucket.id === "string" && bucket.id.trim() ? bucket.id.trim() : null;
      const fraction = typeof bucket.remaining_fraction === "number" && Number.isFinite(bucket.remaining_fraction) ? bucket.remaining_fraction : null;
      if (!id || fraction === null) continue;
      const window = typeof bucket.window === "string" ? bucket.window : "";
      const windowMinutes = WINDOW_MINUTES[window] ?? null;
      const entry: DisplayWindow = {
        key: id,
        label: window ? bucketLabel(groupName || id, window) : id,
        usedPercent: agyUsedPercent(fraction),
        resetsAt: agyResetsAt(bucket.reset_time),
        windowMinutes,
      };
      displayWindows.push(entry);
      const routing: ProviderWindow = { usedPercent: entry.usedPercent, resetsAt: entry.resetsAt, windowMinutes };
      if (id === "gemini-5h") fiveHour = routing;
      if (id === "gemini-weekly") weekly = routing;
    }
  }
  if (displayWindows.length === 0) return unreadable("unsupported", "agy reports no quota for this account");
  return {
    readable: true,
    ...(fiveHour ? { fiveHour } : {}),
    ...(weekly ? { weekly } : {}),
    displayWindows,
  };
}

/** `a.b.c` from a `--version` line; null when there is none. */
export function parseAgyVersion(line: string | null): [number, number, number] | null {
  const match = line?.match(/(\d+)\.(\d+)\.(\d+)/);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

export function agyVersionSupportsUsage(version: readonly [number, number, number] | null): boolean {
  if (!version) return false;
  for (let i = 0; i < 3; i++) {
    if (version[i]! !== AGY_USAGE_MIN_VERSION[i]!) return version[i]! > AGY_USAGE_MIN_VERSION[i]!;
  }
  return true;
}

export interface AgyRunResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  spawnError: NodeJS.ErrnoException | null;
}

/** After the direct child exits, how long its output may still drain before the run settles anyway. */
const DRAIN_GRACE_MS = 500;
/** After a timeout kill, the run settles by then even if no exit is ever reported. */
const KILL_SETTLE_MS = 2_000;

function killGroup(child: ChildProcess): void {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    try { child.kill("SIGKILL"); } catch { /* already gone */ }
  }
}

/**
 * Run agy with stdin closed, bounded output and a hard timeout. agy runs in a
 * process group of its own: a timeout kills the whole group, and so does the
 * end of every run, so a helper agy left behind cannot outlive the probe. The
 * run settles on the child's exit (plus a short drain for its output), never
 * on its pipes closing, which a surviving descendant could hold open forever.
 */
export function runAgyProcess(path: string, args: readonly string[], env: Record<string, string>, timeoutMs: number): Promise<AgyRunResult> {
  return new Promise((resolvePromise) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    let drain: NodeJS.Timeout | undefined;
    let ceiling: NodeJS.Timeout | undefined;
    const child = spawn(path, [...args], { cwd: tmpdir(), env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    const finish = (result: Omit<AgyRunResult, "stdout" | "stderr" | "timedOut">): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (drain) clearTimeout(drain);
      if (ceiling) clearTimeout(ceiling);
      killGroup(child);
      child.stdout?.destroy();
      child.stderr?.destroy();
      resolvePromise({ ...result, stdout, stderr, timedOut });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup(child);
      ceiling = setTimeout(() => finish({ code: null, signal: "SIGKILL", spawnError: null }), KILL_SETTLE_MS);
      ceiling.unref();
    }, timeoutMs);
    timer.unref();
    child.stdout.on("data", (chunk: Buffer) => { if (stdout.length < MAX_OUTPUT_BYTES) stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => { if (stderr.length < MAX_OUTPUT_BYTES) stderr += chunk.toString("utf8"); });
    child.on("error", (error: NodeJS.ErrnoException) => finish({ code: null, signal: null, spawnError: error }));
    child.on("exit", (code, signal) => {
      drain = setTimeout(() => finish({ code, signal, spawnError: null }), DRAIN_GRACE_MS);
      drain.unref();
    });
    child.on("close", (code, signal) => finish({ code, signal, spawnError: null }));
  });
}

/**
 * The real probe. The `--version` answer is cached per binary (path, size,
 * mtime), so an unchanged agy is asked once per daemon.
 */
export function defaultAgyUsageProbe(command: string, timeoutMs: number): AgyUsageProbe {
  const versions = new Map<string, string | null>();
  return async (env) => {
    const childEnv: Record<string, string> = { ...(process.env as Record<string, string>), ...env, ...AGY_USAGE_FORCED_ENV };
    const resolved = resolveExecutable(command, { env: childEnv })?.path ?? null;
    if (!resolved) return unreadable("provider_error", "agy is not installed on this node");
    let identity = resolved;
    try {
      const stat = statSync(resolved);
      identity = `${resolved}\0${stat.size}\0${stat.mtimeMs}`;
    } catch {
      return unreadable("provider_error", "agy is not installed on this node");
    }
    const startedAt = Date.now();
    let versionLine = versions.get(identity);
    if (versionLine === undefined) {
      const versionBudget = Math.min(VERSION_TIMEOUT_MS, timeoutMs);
      const answered = await runAgyProcess(resolved, ["--version"], childEnv, versionBudget);
      if (answered.timedOut) return unreadable("timeout", `agy --version timed out after ${versionBudget}ms`);
      versionLine = answered.code === 0 ? answered.stdout.split("\n").map((line) => line.trim()).find(Boolean)?.slice(0, 120) ?? null : null;
      // A timed-out or failed version check is not cached: it may be transient.
      if (answered.code === 0) versions.set(identity, versionLine);
    }
    const version = parseAgyVersion(versionLine);
    if (!agyVersionSupportsUsage(version)) {
      return unreadable("unsupported", version
        ? `agy ${version.join(".")} has no /usage quota command (needs ${AGY_USAGE_MIN_VERSION.join(".")} or newer)`
        : "agy did not report a version that has the /usage quota command");
    }
    // The version check spends from the same budget the caller bounds the whole probe with.
    const budgetMs = timeoutMs - Math.max(0, Date.now() - startedAt);
    if (budgetMs <= 0) return unreadable("timeout", `agy /usage probe timed out after ${timeoutMs}ms`);
    const result = await runAgyProcess(resolved, AGY_USAGE_ARGS, childEnv, budgetMs);
    if (result.spawnError) return unreadable("provider_error", `agy /usage probe could not start (${result.spawnError.code ?? "error"})`);
    if (result.timedOut) return unreadable("timeout", `agy /usage probe timed out after ${timeoutMs}ms`);
    if (result.code !== 0) {
      if (SIGNED_OUT.test(`${result.stdout}\n${result.stderr}`)) return unreadable("auth_failed", SIGNED_OUT_MESSAGE);
      // A failing run may still print its JSON status.
      const parsed = jsonObject(result.stdout) ? parseAgyUsage(result.stdout) : null;
      if (parsed && !parsed.readable && parsed.unreadableReason !== "provider_error") return parsed;
      return unreadable("provider_error", `agy /usage probe exited with ${result.code ?? result.signal ?? "no status"}`);
    }
    return parseAgyUsage(result.stdout);
  };
}
