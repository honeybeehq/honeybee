import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import type { BeeRow } from "../../core/src/index.ts";
import { inspectProcess, sameProcess, type ProcessInspection } from "../../driver-hsr/src/psutil.ts";
import { inspectRunnerStatusFile, type RunnerStatusCheck, type VerifiedRunnerTarget } from "../../driver-hsr/src/runner-ownership.ts";
import type { RunnerHostConfig } from "../../driver-hsr/src/runner-host.ts";

export interface LockHolderProcess {
  pid: number;
  app: string | null;
}

export type ThreadWriterLockInspection =
  | { kind: "own_runner"; target: VerifiedRunnerTarget; pid: number; app: string | null }
  | { kind: "unverified_own_runner"; pid: number; app: string | null; generation: number; reason: string }
  | { kind: "foreign_holder"; pid: number; app: string | null }
  | { kind: "unknown" };

export const MAX_ANCESTOR_DEPTH = 12;
export const MAX_HOLDERS_PER_LOCK = 4;
export const DEFAULT_LSOF_TIMEOUT_MS = 1_000;
export const DEFAULT_PS_TIMEOUT_MS = 500;
export const DEFAULT_LOCK_LOOKUP_TIMEOUT_MS = 1_500;
export const DEFAULT_LOCK_MAX_CONCURRENT = 4;
export const DEFAULT_LOCK_MAX_PENDING = 32;
const MAX_SUBPROCESS_STDOUT_BYTES = 256 * 1024;

function sanitizeAppName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[\r\n\t\x00-\x1f\x7f]+/g, " ").trim();
  if (cleaned.length === 0) return null;
  return cleaned.slice(0, 80);
}

export function appBundleName(text: string): string | null {
  const match = /\/([^/\r\n]+\.app)(?:\/|$)/.exec(text);
  return match ? sanitizeAppName(match[1]) : null;
}

function readDarwinCommSync(pid: number): string | null {
  try {
    const out = execFileSync("/bin/ps", ["-ww", "-o", "comm=", "-p", String(pid)], {
      encoding: "utf8",
      timeout: DEFAULT_PS_TIMEOUT_MS,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return out.length > 0 ? out : null;
  } catch {
    return null;
  }
}

function runCommandBounded(
  binary: string,
  args: readonly string[],
  timeoutMs: number,
  activeChildren?: Set<ChildProcess>,
): Promise<{ ok: boolean; stdout: string; enoent: boolean }> {
  return new Promise((resolve) => {
    let settled = false;
    let stdout = "";
    let stdoutBytes = 0;
    let child: ChildProcess;
    try {
      child = spawn(binary, args, { stdio: ["ignore", "pipe", "ignore"] });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      resolve({ ok: false, stdout: "", enoent: code === "ENOENT" });
      return;
    }
    activeChildren?.add(child);
    const finish = (ok: boolean, enoent = false): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      activeChildren?.delete(child);
      resolve({ ok, stdout, enoent });
    };
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch {}
      try { child.stdout?.destroy(); } catch {}
      child.unref();
      finish(false);
    }, timeoutMs);
    timer.unref();
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      if (settled) return;
      const bytes = Buffer.byteLength(chunk, "utf8");
      if (stdoutBytes + bytes > MAX_SUBPROCESS_STDOUT_BYTES) {
        stdout += chunk.slice(0, Math.max(0, MAX_SUBPROCESS_STDOUT_BYTES - stdoutBytes));
        stdoutBytes = MAX_SUBPROCESS_STDOUT_BYTES;
        try { child.stdout?.destroy(); } catch {}
        return;
      }
      stdout += chunk;
      stdoutBytes += bytes;
    });
    child.once("error", (error) => {
      finish(false, (error as NodeJS.ErrnoException).code === "ENOENT");
    });
    child.once("close", (code) => {
      finish(code === 0);
    });
  });
}

async function readDarwinCommAsync(
  pid: number,
  timeoutMs = DEFAULT_PS_TIMEOUT_MS,
  activeChildren?: Set<ChildProcess>,
): Promise<string | null> {
  const res = await runCommandBounded("/bin/ps", ["-ww", "-o", "comm=", "-p", String(pid)], timeoutMs, activeChildren);
  const trimmed = res.stdout.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function describeProcessApp(
  pid: number,
  lsofComm?: string | null,
  inspect: (pid: number) => ProcessInspection = inspectProcess,
): string | null {
  if (process.platform === "linux") {
    try {
      const comm = readFileSync(`/proc/${pid}/comm`, "utf8").trim();
      const name = sanitizeAppName(comm);
      if (name) return name;
    } catch {}
    try {
      const cmdline = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0")[0];
      const name = sanitizeAppName(cmdline ? basename(cmdline) : null);
      if (name) return name;
    } catch {}
    return sanitizeAppName(lsofComm);
  }
  if (process.platform === "darwin") {
    const comm = readDarwinCommSync(pid);
    if (comm) {
      const bundle = appBundleName(comm);
      if (bundle) return bundle;
    }
    const observed = inspect(pid);
    if (observed.kind === "present" && observed.ppid > 1) {
      const parentComm = readDarwinCommSync(observed.ppid);
      if (parentComm) {
        const parentBundle = appBundleName(parentComm);
        if (parentBundle) return parentBundle;
      }
    }
    if (comm) {
      const name = sanitizeAppName(basename(comm));
      if (name) return name;
    }
    return sanitizeAppName(lsofComm);
  }
  return sanitizeAppName(lsofComm);
}

export async function describeProcessAppAsync(
  pid: number,
  lsofComm?: string | null,
  opts: {
    inspect?: (pid: number) => ProcessInspection;
    psTimeoutMs?: number;
    activeChildren?: Set<ChildProcess>;
  } = {},
): Promise<string | null> {
  const inspect = opts.inspect ?? inspectProcess;
  if (process.platform === "linux") {
    try {
      const comm = (await readFile(`/proc/${pid}/comm`, "utf8")).trim();
      const name = sanitizeAppName(comm);
      if (name) return name;
    } catch {}
    try {
      const cmdline = (await readFile(`/proc/${pid}/cmdline`, "utf8")).split("\0")[0];
      const name = sanitizeAppName(cmdline ? basename(cmdline) : null);
      if (name) return name;
    } catch {}
    return sanitizeAppName(lsofComm);
  }
  if (process.platform === "darwin") {
    const timeoutMs = opts.psTimeoutMs ?? DEFAULT_PS_TIMEOUT_MS;
    const comm = await readDarwinCommAsync(pid, timeoutMs, opts.activeChildren);
    if (comm) {
      const bundle = appBundleName(comm);
      if (bundle) return bundle;
    }
    const observed = inspect(pid);
    if (observed.kind === "present" && observed.ppid > 1) {
      const parentComm = await readDarwinCommAsync(observed.ppid, timeoutMs, opts.activeChildren);
      if (parentComm) {
        const parentBundle = appBundleName(parentComm);
        if (parentBundle) return parentBundle;
      }
    }
    if (comm) {
      const name = sanitizeAppName(basename(comm));
      if (name) return name;
    }
    return sanitizeAppName(lsofComm);
  }
  return sanitizeAppName(lsofComm);
}

export function parseProcLocks(contents: string, dev: bigint, ino: bigint): number[] {
  const major = ((dev >> 8n) & 0xfffn) | ((dev >> 32n) & ~0xfffn);
  const minor = (dev & 0xffn) | ((dev >> 12n) & ~0xffn);
  const pids = new Set<number>();
  for (const line of contents.split("\n")) {
    const match = /^\d+:\s+\S+\s+\S+\s+\S+\s+(\d+)\s+([0-9a-fA-F]+):([0-9a-fA-F]+):(\d+)\b/.exec(line.trim());
    if (!match) continue;
    const pid = Number(match[1]);
    if (!Number.isSafeInteger(pid) || pid <= 0) continue;
    const lineMajor = BigInt(`0x${match[2]!}`);
    const lineMinor = BigInt(`0x${match[3]!}`);
    const lineIno = BigInt(match[4]!);
    if (lineMajor === major && lineMinor === minor && lineIno === ino) pids.add(pid);
  }
  return [...pids];
}

export function parseLsofOutput(output: string): Array<{ pid: number; comm: string | null }> {
  const result = new Map<number, string | null>();
  let currentPid: number | null = null;
  for (const line of output.split("\n")) {
    if (line.length < 2) continue;
    const tag = line[0];
    const value = line.slice(1).trim();
    if (tag === "p") {
      const pid = Number(value);
      if (Number.isSafeInteger(pid) && pid > 0) {
        currentPid = pid;
        if (!result.has(pid)) result.set(pid, null);
      } else {
        currentPid = null;
      }
    } else if (tag === "c" && currentPid !== null && value.length > 0) {
      result.set(currentPid, value.replace(/\\x20/g, " "));
    }
  }
  return [...result.entries()].map(([pid, comm]) => ({ pid, comm }));
}

function lsofCandidates(): string[] {
  return process.platform === "darwin"
    ? ["/usr/sbin/lsof", "lsof"]
    : ["/usr/bin/lsof", "/usr/sbin/lsof", "lsof"];
}

function runLsofSync(lockPath: string): Array<{ pid: number; comm: string | null }> {
  for (const binary of lsofCandidates()) {
    if (binary.startsWith("/") && !existsSync(binary)) continue;
    try {
      const out = execFileSync(binary, ["-F", "pcn", "--", lockPath], {
        encoding: "utf8",
        timeout: DEFAULT_LSOF_TIMEOUT_MS,
        stdio: ["ignore", "pipe", "ignore"],
      });
      return parseLsofOutput(out);
    } catch (error) {
      const err = error as { code?: string; status?: number; stdout?: string | Buffer };
      if (err.code === "ENOENT") continue;
      if (typeof err.stdout === "string" && err.stdout.length > 0) return parseLsofOutput(err.stdout);
      if (Buffer.isBuffer(err.stdout) && err.stdout.length > 0) return parseLsofOutput(err.stdout.toString("utf8"));
      return [];
    }
  }
  return [];
}

async function runLsofAsync(
  lockPath: string,
  timeoutMs = DEFAULT_LSOF_TIMEOUT_MS,
  activeChildren?: Set<ChildProcess>,
): Promise<Array<{ pid: number; comm: string | null }>> {
  for (const binary of lsofCandidates()) {
    if (binary.startsWith("/") && !existsSync(binary)) continue;
    const res = await runCommandBounded(binary, ["-F", "pcn", "--", lockPath], timeoutMs, activeChildren);
    if (res.enoent) continue;
    if (res.stdout.length > 0) return parseLsofOutput(res.stdout);
    return [];
  }
  return [];
}

export function findLockHolders(
  lockPath: string,
  inspect: (pid: number) => ProcessInspection = inspectProcess,
  maxHolders = MAX_HOLDERS_PER_LOCK,
): LockHolderProcess[] {
  let st: ReturnType<typeof statSync>;
  try {
    st = statSync(lockPath, { bigint: true });
    if (!st.isFile()) return [];
  } catch {
    return [];
  }
  const holders = new Map<number, string | null>();
  if (process.platform === "linux") {
    try {
      const locks = readFileSync("/proc/locks", "utf8");
      for (const pid of parseProcLocks(locks, st.dev as bigint, st.ino as bigint)) {
        holders.set(pid, null);
      }
    } catch {}
  }
  if (holders.size === 0) {
    for (const entry of runLsofSync(lockPath)) {
      if (!holders.has(entry.pid)) holders.set(entry.pid, entry.comm);
    }
  }
  return [...holders.entries()].slice(0, maxHolders).map(([pid, comm]) => ({
    pid,
    app: describeProcessApp(pid, comm, inspect),
  }));
}

export async function findLockHoldersAsync(
  lockPath: string,
  opts: {
    inspect?: (pid: number) => ProcessInspection;
    maxHolders?: number;
    lsofTimeoutMs?: number;
    psTimeoutMs?: number;
    activeChildren?: Set<ChildProcess>;
  } = {},
): Promise<LockHolderProcess[]> {
  const inspect = opts.inspect ?? inspectProcess;
  const maxHolders = opts.maxHolders ?? MAX_HOLDERS_PER_LOCK;
  let st: Awaited<ReturnType<typeof stat>>;
  try {
    st = await stat(lockPath, { bigint: true });
    if (!st.isFile()) return [];
  } catch {
    return [];
  }
  const holders = new Map<number, string | null>();
  if (process.platform === "linux") {
    try {
      const locks = await readFile("/proc/locks", "utf8");
      for (const pid of parseProcLocks(locks, st.dev as bigint, st.ino as bigint)) {
        holders.set(pid, null);
      }
    } catch {}
  }
  if (holders.size === 0) {
    for (const entry of await runLsofAsync(lockPath, opts.lsofTimeoutMs ?? DEFAULT_LSOF_TIMEOUT_MS, opts.activeChildren)) {
      if (!holders.has(entry.pid)) holders.set(entry.pid, entry.comm);
    }
  }
  const entries = [...holders.entries()].slice(0, maxHolders);
  const out: LockHolderProcess[] = [];
  for (const [pid, comm] of entries) {
    const app = await describeProcessAppAsync(pid, comm, {
      inspect,
      psTimeoutMs: opts.psTimeoutMs,
      activeChildren: opts.activeChildren,
    });
    out.push({ pid, app });
  }
  return out;
}

export function resolveCodexThreadLockPath(opts: {
  bee: Pick<BeeRow, "id" | "providerSessionId" | "forkSeed" | "env">;
  generation: number;
  runnersDir: string;
  agentEnv?: Record<string, string>;
  accountHome?: string | null;
}): string | null {
  const threadId = opts.bee.providerSessionId ?? opts.bee.forkSeed;
  if (!threadId || threadId.includes("/") || threadId.includes("\\") || threadId.includes("..")) return null;
  let codexHome: string | null = null;
  try {
    const configPath = join(opts.runnersDir, `${opts.bee.id}.${opts.generation}.json`);
    const cfg = JSON.parse(readFileSync(configPath, "utf8")) as Partial<RunnerHostConfig>;
    if (cfg.beeId === opts.bee.id && cfg.generation === opts.generation) {
      codexHome = cfg.env?.CODEX_HOME || (cfg.env?.HOME ? join(cfg.env.HOME, ".codex") : null);
    }
  } catch {}
  if (!codexHome) {
    codexHome = opts.accountHome
      || opts.bee.env.CODEX_HOME
      || opts.agentEnv?.CODEX_HOME
      || (opts.bee.env.HOME ? join(opts.bee.env.HOME, ".codex") : null)
      || (opts.agentEnv?.HOME ? join(opts.agentEnv.HOME, ".codex") : null);
  }
  if (!codexHome) return null;
  return join(codexHome, "thread-writer-locks", `${threadId}.lock`);
}

type PresentProcess = Extract<ProcessInspection, { kind: "present" }>;

export function collectProcessLineage(
  pid: number,
  inspect: (pid: number) => ProcessInspection = inspectProcess,
  maxDepth = MAX_ANCESTOR_DEPTH,
): Array<{ pid: number; observed: PresentProcess }> {
  const lineage: Array<{ pid: number; observed: PresentProcess }> = [];
  const visited = new Set<number>();
  let currentPid = pid;
  let childObserved: PresentProcess | null = null;
  for (let depth = 0; depth <= maxDepth; depth++) {
    if (!Number.isSafeInteger(currentPid) || currentPid <= 1 || visited.has(currentPid)) break;
    visited.add(currentPid);
    const observed = inspect(currentPid);
    if (observed.kind !== "present" || observed.state !== "live") break;
    if (childObserved !== null) {
      if (observed.uid !== childObserved.uid || observed.startedAtMs > childObserved.startedAtMs + 1_000) break;
    }
    lineage.push({ pid: currentPid, observed });
    childObserved = observed;
    currentPid = observed.ppid;
  }
  return lineage;
}

function classifyLockHolders(
  rawHolders: readonly LockHolderProcess[],
  opts: {
    beeId: string;
    generation: number;
    currentHostPid: number | null;
    currentAgentPid: number | null;
    runnersDir: string;
    priorGenerations: readonly number[];
    canEndPriorRunner: (beeId: string, generation: number) => { allowed: boolean; reason?: string };
    inspect: (pid: number) => ProcessInspection;
  },
): ThreadWriterLockInspection {
  const inspectedHolders: Array<{ holder: LockHolderProcess; lineage: Array<{ pid: number; observed: PresentProcess }> }> = [];
  for (const holder of rawHolders) {
    if (holder.pid === opts.currentHostPid || holder.pid === opts.currentAgentPid) continue;
    const lineage = collectProcessLineage(holder.pid, opts.inspect);
    if (lineage.some((node) => node.pid === opts.currentHostPid || node.pid === opts.currentAgentPid)) continue;
    inspectedHolders.push({ holder, lineage });
  }
  if (inspectedHolders.length === 0) return { kind: "unknown" };

  const prior = [...new Set(opts.priorGenerations)]
    .filter((gen) => Number.isSafeInteger(gen) && gen > 0 && gen < opts.generation)
    .sort((a, b) => b - a);
  const priorChecks: Array<{ generation: number; check: RunnerStatusCheck }> = [];
  for (const generation of prior) {
    const check = inspectRunnerStatusFile(opts.runnersDir, opts.beeId, generation, {
      maxGenerationExclusive: opts.generation,
      inspect: opts.inspect,
    });
    if (check.kind === "absent" || check.kind === "exited") continue;
    priorChecks.push({ generation, check });
  }

  for (const { holder, lineage } of inspectedHolders) {
    const nodes: Array<{ pid: number; observed: PresentProcess | null }> = lineage.length > 0
      ? lineage
      : [{ pid: holder.pid, observed: null }];
    for (const { generation, check } of priorChecks) {
      for (const node of nodes) {
        if (check.kind === "unverified") {
          if (check.status && (check.status.hostPid === node.pid || check.status.agentPid === node.pid)) {
            return {
              kind: "unverified_own_runner",
              pid: holder.pid,
              app: holder.app,
              generation,
              reason: check.reason,
            };
          }
          continue;
        }
        if (check.kind !== "live") continue;
        const matchesAgent = check.target.agent !== null
          && node.observed !== null
          && sameProcess(check.target.agent, node.observed);
        const matchesHost = check.target.host !== null
          && node.observed !== null
          && sameProcess(check.target.host, node.observed);
        if (!matchesAgent && !matchesHost) {
          if (check.target.status.agentPid === node.pid && check.target.agent === null) {
            return {
              kind: "unverified_own_runner",
              pid: holder.pid,
              app: holder.app,
              generation,
              reason: "missing_birth",
            };
          }
          continue;
        }
        const gate = opts.canEndPriorRunner(opts.beeId, generation);
        if (!gate.allowed) {
          return {
            kind: "unverified_own_runner",
            pid: holder.pid,
            app: holder.app,
            generation,
            reason: gate.reason ?? "protected",
          };
        }
        return {
          kind: "own_runner",
          target: check.target,
          pid: holder.pid,
          app: holder.app,
        };
      }
    }
  }

  const first = inspectedHolders[0]!.holder;
  return { kind: "foreign_holder", pid: first.pid, app: first.app };
}

export function inspectThreadWriterLock(opts: {
  beeId: string;
  generation: number;
  currentHostPid: number | null;
  currentAgentPid: number | null;
  runnersDir: string;
  priorGenerations: readonly number[];
  canEndPriorRunner: (beeId: string, generation: number) => { allowed: boolean; reason?: string };
  lockPath: string | null;
  findHolders?: (lockPath: string) => LockHolderProcess[];
  inspect?: (pid: number) => ProcessInspection;
}): ThreadWriterLockInspection {
  if (!opts.lockPath) return { kind: "unknown" };
  const inspect = opts.inspect ?? inspectProcess;
  const findHolders = opts.findHolders ?? ((path: string) => findLockHolders(path, inspect));
  return classifyLockHolders(findHolders(opts.lockPath), { ...opts, inspect });
}

export async function inspectThreadWriterLockAsync(opts: {
  beeId: string;
  generation: number;
  currentHostPid: number | null;
  currentAgentPid: number | null;
  runnersDir: string;
  priorGenerations: readonly number[];
  canEndPriorRunner: (beeId: string, generation: number) => { allowed: boolean; reason?: string };
  lockPath: string | null;
  findHolders?: (lockPath: string, activeChildren?: Set<ChildProcess>) => Promise<LockHolderProcess[]>;
  inspect?: (pid: number) => ProcessInspection;
  lsofTimeoutMs?: number;
  psTimeoutMs?: number;
  activeChildren?: Set<ChildProcess>;
}): Promise<ThreadWriterLockInspection> {
  if (!opts.lockPath) return { kind: "unknown" };
  const inspect = opts.inspect ?? inspectProcess;
  const findHolders = opts.findHolders ?? ((path: string, children?: Set<ChildProcess>) =>
    findLockHoldersAsync(path, {
      inspect,
      lsofTimeoutMs: opts.lsofTimeoutMs,
      psTimeoutMs: opts.psTimeoutMs,
      activeChildren: children,
    }));
  const holders = await findHolders(opts.lockPath, opts.activeChildren);
  return classifyLockHolders(holders, { ...opts, inspect });
}

export class ThreadWriterLockResolverQueue {
  private readonly maxConcurrent: number;
  private readonly maxPending: number;
  private readonly lookupTimeoutMs: number;
  private active = 0;
  private closed = false;
  private readonly activeChildren = new Set<ChildProcess>();
  private readonly queue: Array<() => void> = [];

  constructor(opts: { maxConcurrent?: number; maxPending?: number; lookupTimeoutMs?: number } = {}) {
    this.maxConcurrent = opts.maxConcurrent ?? DEFAULT_LOCK_MAX_CONCURRENT;
    this.maxPending = opts.maxPending ?? DEFAULT_LOCK_MAX_PENDING;
    this.lookupTimeoutMs = opts.lookupTimeoutMs ?? DEFAULT_LOCK_LOOKUP_TIMEOUT_MS;
  }

  run<T>(task: (activeChildren: Set<ChildProcess>) => Promise<T>, fallback: T): Promise<T> {
    if (this.closed) return Promise.resolve(fallback);
    if (this.active >= this.maxConcurrent && this.queue.length >= this.maxPending) {
      return Promise.resolve(fallback);
    }
    return new Promise<T>((resolve) => {
      let settled = false;
      const done = (value: T): void => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const execute = (): void => {
        if (this.closed || settled) {
          done(fallback);
          this.pump();
          return;
        }
        this.active += 1;
        const localChildren = new Set<ChildProcess>();
        const trackedProxy = {
          add: (child: ChildProcess) => {
            localChildren.add(child);
            this.activeChildren.add(child);
            return trackedProxy;
          },
          delete: (child: ChildProcess) => {
            localChildren.delete(child);
            return this.activeChildren.delete(child);
          },
        } as unknown as Set<ChildProcess>;
        const timer = setTimeout(() => {
          for (const child of localChildren) {
            try { child.kill("SIGKILL"); } catch {}
            child.unref();
            this.activeChildren.delete(child);
          }
          localChildren.clear();
          done(fallback);
        }, this.lookupTimeoutMs);
        timer.unref();
        void task(trackedProxy)
          .then((value) => {
            clearTimeout(timer);
            done(value);
          })
          .catch(() => {
            clearTimeout(timer);
            done(fallback);
          })
          .finally(() => {
            clearTimeout(timer);
            for (const child of localChildren) this.activeChildren.delete(child);
            localChildren.clear();
            this.active -= 1;
            this.pump();
          });
      };
      if (this.active < this.maxConcurrent) {
        execute();
      } else {
        this.queue.push(execute);
      }
    });
  }

  private pump(): void {
    while (!this.closed && this.active < this.maxConcurrent && this.queue.length > 0) {
      const next = this.queue.shift()!;
      next();
    }
  }

  cancelAll(): void {
    this.closed = true;
    for (const child of this.activeChildren) {
      try { child.kill("SIGKILL"); } catch {}
      child.unref();
    }
    this.activeChildren.clear();
    const pending = this.queue.splice(0);
    for (const run of pending) run();
  }
}
