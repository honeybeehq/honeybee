import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve as resolvePath } from "node:path";
import { processIdentityValue } from "../../core/src/processIdentity.ts";
import { inspectProcess, sameProcess, type ProcessIdentity, type ProcessInspection } from "./psutil.ts";
import { readRunnerStatus, type RunnerHostConfig, type RunnerStatus } from "./runner-host.ts";

export interface VerifiedRunnerTarget {
  beeId: string;
  generation: number;
  statusPath: string;
  host: ProcessIdentity | null;
  agent: ProcessIdentity | null;
  status: RunnerStatus;
}

export type UnverifiedRunnerReason =
  | "status_mismatch"
  | "hive_dir_mismatch"
  | "generation_not_older"
  | "missing_birth"
  | "pid_reused"
  | "inspection_unavailable";

export type RunnerStatusCheck =
  | { kind: "absent" }
  | { kind: "exited" }
  | {
    kind: "live";
    target: VerifiedRunnerTarget;
    hostObserved: Extract<ProcessInspection, { kind: "present" }> | null;
    agentObserved: Extract<ProcessInspection, { kind: "present" }> | null;
  }
  | {
    kind: "unverified";
    reason: UnverifiedRunnerReason;
    pid: number | null;
    generation: number | null;
    status: RunnerStatus | null;
  };

export function runnerHostIdentity(status: RunnerStatus): ProcessIdentity | null {
  if (typeof status.hostPid !== "number" || !Number.isSafeInteger(status.hostPid) || status.hostPid <= 0) return null;
  if (typeof status.hostBirth !== "string" || status.hostBirth.length === 0) return null;
  const bootId = typeof status.hostBootId === "string"
    ? status.hostBootId
    : status.hostBirth.startsWith("darwin:") ? "" : null;
  if (bootId === null) return null;
  return processIdentityValue({ pid: status.hostPid, birth: status.hostBirth, bootId });
}

export function runnerAgentIdentity(status: RunnerStatus): ProcessIdentity | null {
  if (typeof status.agentPid !== "number" || !Number.isSafeInteger(status.agentPid) || status.agentPid <= 0) return null;
  if (typeof status.agentBirth !== "string" || status.agentBirth.length === 0) return null;
  const bootId = typeof status.agentBootId === "string"
    ? status.agentBootId
    : status.agentBirth.startsWith("darwin:") ? "" : null;
  if (bootId === null) return null;
  return processIdentityValue({ pid: status.agentPid, birth: status.agentBirth, bootId });
}

function canonicalDir(dir: string): string {
  try {
    return realpathSync(dir);
  } catch {
    return resolvePath(dir);
  }
}

function canonicalFile(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolvePath(path);
  }
}

function regularFileInside(dir: string, filePath: string): "ok" | "absent" | "mismatch" {
  try {
    const st = lstatSync(filePath);
    if (!st.isFile() || st.isSymbolicLink()) return "mismatch";
    return dirname(realpathSync(filePath)) === dir ? "ok" : "mismatch";
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? "absent" : "mismatch";
  }
}

export function inspectRunnerStatusFile(
  runnersDir: string,
  beeId: string,
  generation: number,
  opts: {
    maxGenerationExclusive?: number;
    inspect?: (pid: number) => ProcessInspection;
    requireConfig?: boolean;
  } = {},
): RunnerStatusCheck {
  if (!Number.isSafeInteger(generation) || generation <= 0) {
    return { kind: "unverified", reason: "status_mismatch", pid: null, generation: null, status: null };
  }
  const inspect = opts.inspect ?? inspectProcess;
  const dir = canonicalDir(runnersDir);
  const statusPath = join(dir, `${beeId}.${generation}.status.json`);
  const statusFileState = regularFileInside(dir, statusPath);
  if (statusFileState === "absent") return { kind: "absent" };
  if (statusFileState === "mismatch") {
    return { kind: "unverified", reason: "hive_dir_mismatch", pid: null, generation, status: null };
  }
  const status = readRunnerStatus(statusPath);
  if (!status) {
    return { kind: "unverified", reason: "status_mismatch", pid: null, generation, status: null };
  }
  if (status.beeId !== beeId || typeof status.generation !== "number" || status.generation !== generation) {
    return { kind: "unverified", reason: "status_mismatch", pid: status.hostPid, generation: status.generation ?? null, status };
  }
  if (opts.maxGenerationExclusive !== undefined && !(status.generation < opts.maxGenerationExclusive)) {
    return { kind: "unverified", reason: "generation_not_older", pid: status.hostPid, generation: status.generation, status };
  }
  const configPath = join(dir, `${beeId}.${generation}.json`);
  const configFileState = regularFileInside(dir, configPath);
  if (configFileState === "mismatch" || (configFileState === "absent" && opts.requireConfig !== false)) {
    return { kind: "unverified", reason: "hive_dir_mismatch", pid: status.hostPid, generation, status };
  }
  if (configFileState === "ok") {
    let config: Partial<RunnerHostConfig>;
    try {
      config = JSON.parse(readFileSync(configPath, "utf8")) as Partial<RunnerHostConfig>;
    } catch {
      return { kind: "unverified", reason: "hive_dir_mismatch", pid: status.hostPid, generation, status };
    }
    if (
      config.beeId !== beeId
      || config.generation !== generation
      || typeof config.statusPath !== "string"
      || canonicalFile(config.statusPath) !== statusPath
    ) {
      return { kind: "unverified", reason: "hive_dir_mismatch", pid: status.hostPid, generation, status };
    }
  }
  if (status.exited === true) return { kind: "exited" };

  const hostIdentity = runnerHostIdentity(status);
  const agentIdentity = runnerAgentIdentity(status);
  if (hostIdentity === null) {
    return { kind: "unverified", reason: "missing_birth", pid: status.hostPid, generation, status };
  }
  if (hostIdentity.pid === process.pid || agentIdentity?.pid === process.pid || status.agentPid === process.pid) {
    return { kind: "unverified", reason: "status_mismatch", pid: process.pid, generation, status };
  }

  const hostObserved = inspect(hostIdentity.pid);
  if (hostObserved.kind === "unavailable") {
    return { kind: "unverified", reason: "inspection_unavailable", pid: hostIdentity.pid, generation, status };
  }
  const hostLive = sameProcess(hostIdentity, hostObserved) && hostObserved.state === "live";
  const hostReused = hostObserved.kind === "present" && !sameProcess(hostIdentity, hostObserved);

  const hasRawAgentPid = typeof status.agentPid === "number" && Number.isSafeInteger(status.agentPid) && status.agentPid > 0;
  let agentObserved: ProcessInspection | null = null;
  let agentLive = false;
  let agentReused = false;
  if (agentIdentity !== null) {
    agentObserved = inspect(agentIdentity.pid);
    if (agentObserved.kind === "unavailable" && !hostLive) {
      return { kind: "unverified", reason: "inspection_unavailable", pid: agentIdentity.pid, generation, status };
    }
    agentLive = sameProcess(agentIdentity, agentObserved) && agentObserved.state === "live";
    agentReused = agentObserved.kind === "present" && !sameProcess(agentIdentity, agentObserved);
  } else if (hasRawAgentPid && !hostLive) {
    const rawAgent = inspect(status.agentPid!);
    if (rawAgent.kind === "present" && rawAgent.state === "live") {
      return { kind: "unverified", reason: "missing_birth", pid: status.agentPid!, generation, status };
    }
  }

  if (hostLive && hostObserved.kind === "present") {
    const verifiedAgent = agentLive && agentObserved?.kind === "present" ? agentIdentity : null;
    return {
      kind: "live",
      target: { beeId, generation, statusPath, host: hostIdentity, agent: verifiedAgent, status },
      hostObserved,
      agentObserved: verifiedAgent && agentObserved?.kind === "present" ? agentObserved : null,
    };
  }
  if (agentLive && agentIdentity && agentObserved?.kind === "present") {
    return {
      kind: "live",
      target: { beeId, generation, statusPath, host: null, agent: agentIdentity, status },
      hostObserved: null,
      agentObserved,
    };
  }
  if (hostReused || agentReused) {
    return {
      kind: "unverified",
      reason: "pid_reused",
      pid: hostReused ? hostIdentity.pid : agentIdentity!.pid,
      generation,
      status,
    };
  }
  return { kind: "exited" };
}

export function isVerifiedIdentityLive(
  identity: ProcessIdentity | null,
  inspect: (pid: number) => ProcessInspection = inspectProcess,
): boolean {
  if (!identity) return false;
  const observed = inspect(identity.pid);
  return sameProcess(identity, observed) && observed.state === "live";
}

export function signalVerifiedRunner(
  target: VerifiedRunnerTarget,
  signal: "SIGTERM" | "SIGKILL",
  opts: {
    inspect?: (pid: number) => ProcessInspection;
    kill?: (pid: number, signal: "SIGTERM" | "SIGKILL") => void;
  } = {},
): number[] {
  const inspect = opts.inspect ?? inspectProcess;
  const kill = opts.kill ?? ((pid, sig) => process.kill(pid, sig));
  const signaled: number[] = [];
  if (target.host && target.host.pid !== process.pid) {
    const observed = inspect(target.host.pid);
    if (sameProcess(target.host, observed) && observed.state === "live") {
      if (observed.pgid === observed.pid) {
        try {
          kill(-target.host.pid, signal);
          signaled.push(target.host.pid);
        } catch {
          if (isVerifiedIdentityLive(target.host, inspect)) {
            try {
              kill(target.host.pid, signal);
              signaled.push(target.host.pid);
            } catch {}
          }
        }
      } else {
        try {
          kill(target.host.pid, signal);
          signaled.push(target.host.pid);
        } catch {}
      }
    }
  }
  if (target.agent && target.agent.pid !== process.pid && (!target.host || signal === "SIGKILL") && isVerifiedIdentityLive(target.agent, inspect)) {
    try {
      kill(target.agent.pid, signal);
      signaled.push(target.agent.pid);
    } catch {}
  }
  return signaled;
}

export interface RunnerTerminationHandle {
  cancel(): void;
}

export function terminateVerifiedRunnerAsync(
  target: VerifiedRunnerTarget,
  done: (ended: boolean) => void,
  opts: {
    graceMs?: number;
    pollMs?: number;
    maxWaitMs?: number;
    now?: () => number;
    inspect?: (pid: number) => ProcessInspection;
    kill?: (pid: number, signal: "SIGTERM" | "SIGKILL") => void;
  } = {},
): RunnerTerminationHandle {
  const graceMs = opts.graceMs ?? 5000;
  const pollMs = opts.pollMs ?? 25;
  const maxWaitMs = opts.maxWaitMs ?? graceMs + 5000;
  const now = opts.now ?? Date.now;
  const inspect = opts.inspect ?? inspectProcess;
  const kill = opts.kill ?? ((pid, sig) => process.kill(pid, sig));
  const startedAt = now();
  let killed = false;
  let finished = false;
  let timer: NodeJS.Timeout | null = null;

  const stillLive = (): boolean =>
    isVerifiedIdentityLive(target.host, inspect) || isVerifiedIdentityLive(target.agent, inspect);

  const settle = (ended: boolean): void => {
    if (finished) return;
    finished = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    done(ended);
  };

  signalVerifiedRunner(target, "SIGTERM", { inspect, kill });
  if (!stillLive()) {
    queueMicrotask(() => settle(true));
    return { cancel: () => { finished = true; } };
  }

  const check = (): void => {
    if (finished) return;
    if (!stillLive()) {
      settle(true);
      return;
    }
    const elapsed = now() - startedAt;
    if (!killed && elapsed >= graceMs) {
      killed = true;
      signalVerifiedRunner(target, "SIGKILL", { inspect, kill });
      if (!stillLive()) {
        settle(true);
        return;
      }
    }
    if (elapsed >= maxWaitMs) {
      settle(false);
      return;
    }
    timer = setTimeout(check, pollMs);
    timer.unref();
  };

  timer = setTimeout(check, pollMs);
  timer.unref();

  return {
    cancel: () => {
      if (finished) return;
      finished = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}
