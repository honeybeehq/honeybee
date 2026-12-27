import { inspectProcess } from "../../harness/src/processIdentity.ts";
import { observeRunnerExit } from "./runner-exit.ts";
import { runGatedRunnerHost } from "./gated-runner-host.ts";
import { DeliveryReceipts, DELIVERY_FRAME_MAX_BYTES, DELIVERY_STATUS_CAPABILITY, type TaggedDelivery } from "./delivery-receipts.ts";
import { stateFile, runnerStateFiles } from "../../harness/src/statePath.ts";
import type { ExecutionStart, ExecutionProcess } from "../../core/src/executionStart.ts";
import { nativeNodeEnv } from "../../core/src/runtimeEnvironment.ts";
import { describeRepair, promoteScheduling } from "../../core/src/processScheduling.ts";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { basename, dirname } from "node:path";

/**
 * HSR runner host — the tiny process that makes daemon restarts invisible to
 * runtimes (contract §3.2 + invariant 1's spirit: a deploy must not kill the
 * fleet).
 *
 * Before this host, the daemon spawned agent CLIs directly and owned their
 * stdio pipes; a daemon restart closed the pipe ends and every harness that
 * waits on stdin (claude/codex stream modes) died on EOF/EPIPE — the
 * "deploys kill all hsr runtimes" incident class, mislabeled machine_restart
 * at the next boot. The host inverts the ownership:
 *
 *   daemon ──spawns──▶ host (detached, own pgroup, survives the daemon)
 *                       └──spawns──▶ agent CLI (host's child, SAME pgroup,
 *                                    pipes owned by the host)
 *
 * The host is deliberately dumb — it holds pipes and moves bytes; every
 * decision stays in the daemon:
 *  - agent stdout  → session log file, with generated-image payloads that
 *    already exist on disk replaced by bounded file references, AND a
 *    verbatim output-only, generation-scoped observation journal. The driver
 *    observes the latter: restart replay can never cross generations or
 *    mistake a daemon→agent command from the bidirectional transcript for
 *    runner evidence.
 *  - agent stderr  → the `<beeId>.stderr.log` sidecar.
 *
 * Lifecycle: the host exits when the agent exits (after writing the exit
 * status) — host liveness IS runtime liveness, so the daemon's pid-identity
 * adoption (pid + start time) works unchanged with the host's pid on the
 * runtime row. SIGTERM to the shared pgroup reaches the agent directly (its
 * graceful stop); the host ignores SIGTERM/SIGINT/SIGHUP and simply outlives
 * the agent by the milliseconds needed to record the exit.
 */

export interface RunnerHostConfig {
  executionStart?: ExecutionStart;
  executionOwner?: ExecutionProcess;
  beeId: string;
  generation: number;
  command: string;
  args: string[];
  cwd?: string;
  env?: Record<string, string>;
  sessionLogPath: string;
  /** Output-only structured evidence for exactly (beeId, generation). */
  observationLogPath: string;
  sidecarPath: string;
  socketPath: string;
  statusPath: string;
  /** Adapter boot lines, written to agent stdin immediately after spawn. */
  bootLines: string[];
}

export interface RunnerStatus {
  capabilities?: string[];
  hostBirth?: string;
  hostBootId?: string;
  agentBirth?: string;
  agentBootId?: string;
  executionIntentId?: string;
  executionDigest?: string;
  executionState?: "waiting" | "released" | "started" | "cancelled";
  hostPid: number;
  /** Present on v15+ hosts; absence identifies a legacy non-replayable host. */
  beeId?: string;
  generation?: number;
  agentPid?: number;
  /** The stdin lane could not be established (e.g. socket path unusable). */
  socketError?: string;
  /** Output-only journal persistence failed; recovery must fail closed. */
  observationError?: string;
  spawnError?: string;
  exited?: boolean;
  outputDrainTimedOut?: boolean;
  exitCode?: number | null;
  exitSignal?: string | null;
  at: number;
}

/** Atomic-enough status write: tmp + rename races are overkill for a single
 * writer; a torn read simply retries on the driver's next poll. */
function writeStatus(path: string, status: RunnerStatus): void {
  try {
    writeFileSync(path, JSON.stringify(status));
  } catch {
    // The driver falls back to pid-liveness when status is unreadable.
  }
}

export function readRunnerStatus(path: string): RunnerStatus | null {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as RunnerStatus;
    return typeof parsed?.hostPid === "number" ? parsed : null;
  } catch {
    return null;
  }
}

function replaceImageGenerationResults(value: unknown): void {
  if (value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) replaceImageGenerationResults(item);
    return;
  }

  const record = value as Record<string, unknown>;
  if (
    record.type === "imageGeneration" &&
    typeof record.result === "string" &&
    typeof record.savedPath === "string"
  ) {
    const result = record.result;
    record.result = {
      $ref: "file",
      path: record.savedPath,
      bytes: Buffer.byteLength(result, "utf8"),
      sha256: createHash("sha256").update(result, "utf8").digest("hex"),
    };
  }
  for (const child of Object.values(record)) replaceImageGenerationResults(child);
}

/** Keep inbound session-log records bounded when Codex already persisted the
 * generated image. The observation journal remains the verbatim replay source. */
function sessionLogLine(line: string): string {
  if (!line.includes('"imageGeneration"') || !line.includes('"result":"')) return line;
  try {
    const parsed: unknown = JSON.parse(line);
    replaceImageGenerationResults(parsed);
    return JSON.stringify(parsed);
  } catch {
    return line;
  }
}

function testFixtureLeaseHeld(lease: string, ownerAlive: (pid: number) => boolean = pidAlive): boolean {
  const separator = lease.indexOf(":");
  const ownerPid = Number(lease.slice(0, separator));
  const leaseDir = lease.slice(separator + 1);
  return separator > 0 && Number.isSafeInteger(ownerPid) && ownerPid > 1 && leaseDir !== "" && existsSync(leaseDir) && ownerAlive(ownerPid);
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function bindToTestFixtureLease(lease: string | undefined): void {
  if (!lease) return;
  const check = (): void => {
    if (testFixtureLeaseHeld(lease)) return;
    try {
      process.kill(-process.pid, "SIGKILL");
    } finally {
      process.exit(1);
    }
  };
  check();
  setInterval(check, 500).unref();
}

export const RUNNER_SOCKET_FILE = "stdin.sock";

export function removeRunnerSocket(socketPath: string): void {
  rmSync(socketPath, { force: true });
  if (basename(socketPath) !== RUNNER_SOCKET_FILE) return;
  try {
    rmdirSync(dirname(socketPath));
  } catch {
    // Already gone, or something else still lives there.
  }
}

export function runRunnerHost(configPath: string): void {
  stateFile(configPath, "runner configPath");
  const cfg = JSON.parse(readFileSync(configPath, "utf8")) as RunnerHostConfig;
  runnerStateFiles(cfg);
  mkdirSync(dirname(cfg.socketPath), { recursive: true, mode: 0o700 });
  bindToTestFixtureLease(process.env.HIVE_TEST_FIXTURE_LEASE);
  const scheduling = promoteScheduling({ probeIo: false });
  if (scheduling.before.demoted) {
    try {
      mkdirSync(dirname(cfg.sidecarPath), { recursive: true });
      appendFileSync(cfg.sidecarPath, `runner host scheduling: ${describeRepair(scheduling)}\n`);
    } catch {}
  }
  if (Object.hasOwn(cfg,"executionStart") || Object.hasOwn(cfg,"executionOwner")) {
    if (!cfg.executionStart || !cfg.executionOwner) throw new Error("Missing fenced host origin");
    runGatedRunnerHost(cfg,sessionLogLine); return;
  }
  mkdirSync(dirname(cfg.sessionLogPath), { recursive: true });
  mkdirSync(dirname(cfg.observationLogPath), { recursive: true });
  // Exact generation journal exists before the status becomes adoptable.
  writeFileSync(cfg.observationLogPath, "", { flag: "a" });
  const hostIdentity = inspectProcess(process.pid);
  const status: RunnerStatus = {
    capabilities: [DELIVERY_STATUS_CAPABILITY],
    hostPid: process.pid,
    ...(hostIdentity.kind === "present" ? { hostBirth: hostIdentity.birth, hostBootId: hostIdentity.bootId } : {}),
    beeId: cfg.beeId,
    generation: cfg.generation,
    at: Date.now(),
  };
  writeStatus(cfg.statusPath, status);
  const deliveries = new DeliveryReceipts(cfg.beeId, cfg.generation);

  // The host must outlive the daemon AND the agent's graceful stop signals:
  // TERM/INT to the shared pgroup are for the AGENT; the host's own exit is
  // bound to the agent's, never to a signal.
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) {
    process.on(signal, () => undefined);
  }

  // NOT detached: the agent joins the host's process group, so the daemon's
  // existing group signaling (TERM/KILL to -pid) reaches the whole tree.
  const child: ChildProcess = spawn(cfg.command, cfg.args, {
    cwd: cfg.cwd,
    env: cfg.env ?? nativeNodeEnv(),
    stdio: ["pipe", "pipe", "pipe"],
  });

  let finished = false;
  const finish = (patch: Partial<RunnerStatus>): void => {
    if (finished) return;
    finished = true;
    Object.assign(status, patch, { at: Date.now() });
    writeStatus(cfg.statusPath, status);
    try {
      server.close();
    } catch {
      // Already closed.
    }
    try {
      removeRunnerSocket(cfg.socketPath);
    } catch {
      // Best effort; a stale socket path is re-unlinked on the next spawn.
    }
    // Status and log writes above are synchronous; nothing left to wait for.
    process.exit(0);
  };

  child.on("spawn", () => {
    status.agentPid = child.pid ?? -1;
    const agentIdentity = typeof child.pid === "number" ? inspectProcess(child.pid) : null;
    if (agentIdentity?.kind === "present") {
      status.agentBirth = agentIdentity.birth;
      status.agentBootId = agentIdentity.bootId;
    }
    status.at = Date.now();
    writeStatus(cfg.statusPath, status);
  });
  child.on("error", (err) => {
    appendFileSync(cfg.sidecarPath, `spawn error: ${String(err?.message ?? err)}\n`);
    finish({ spawnError: String(err?.message ?? err), exited: true, exitCode: null, exitSignal: null });
  });
  observeRunnerExit(child, (code, signal, outputDrainTimedOut) => {
    finish({ exited: true, exitCode: code, exitSignal: signal, ...(outputDrainTimedOut ? { outputDrainTimedOut } : {}) });
  });
  child.stdin?.on("error", () => undefined);

  // stdout → observation journal verbatim and session log bounded, retaining
  // the line rules (strip \r, skip blank lines, one trailing \n per line).
  let rest = "";
  child.stdout?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => {
    const data = rest + chunk;
    const lines = data.split("\n");
    rest = lines.pop() ?? "";
    for (const rawLine of lines) {
      const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
      if (line.trim().length === 0) continue;
      deliveries.observe(line);
      try {
        // Recovery evidence first. If the daemon dies immediately after this
        // synchronous append, its successor can replay the line from the core
        // cursor even when the old daemon never observed it.
        appendFileSync(cfg.observationLogPath, `${line}\n`);
      } catch (error) {
        status.observationError = String((error as Error)?.message ?? error);
        status.at = Date.now();
        writeStatus(cfg.statusPath, status);
      }
      try {
        appendFileSync(cfg.sessionLogPath, `${sessionLogLine(line)}\n`);
      } catch {
        // Transcript diagnostics are independent from lifecycle evidence.
        // Never crash the host or suppress the observation journal over it.
      }
    }
  });
  child.stderr?.on("data", (chunk: Buffer | string) => {
    try {
      appendFileSync(cfg.sidecarPath, String(chunk));
    } catch {
      // Diagnostics only.
    }
  });

  // Write-only stdin lane. Multiple daemon generations connect sequentially;
  // concurrent connections are harmless (writes interleave at line level).
  rmSync(cfg.socketPath, { force: true });
  const server: Server = createServer((socket: Socket) => {
    let buffered = "";
    let bufferedBytes = 0;
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      const parts = chunk.split("\n");
      if (parts.length === 1) {
        buffered += chunk;
        bufferedBytes += Buffer.byteLength(chunk);
        if (bufferedBytes > DELIVERY_FRAME_MAX_BYTES) socket.destroy();
        return;
      }
      const frames = [buffered + parts[0], ...parts.slice(1, -1)];
      buffered = parts[parts.length - 1]!;
      bufferedBytes = Buffer.byteLength(buffered);
      for (const frame of frames) {
        if (Buffer.byteLength(frame + "\n") > DELIVERY_FRAME_MAX_BYTES) { socket.destroy(); return; }
        if (frame.trim().length === 0) continue;
        try {
          const parsed = JSON.parse(frame) as { op?: string; line?: string; delivery?: TaggedDelivery };
          if (parsed.op === "delivery_status" && parsed.delivery) {
            const receipt = deliveries.status(parsed.delivery);
            if (Number.isSafeInteger(receipt.id) && typeof receipt.digest === "string" && /^[a-f0-9]{64}$/.test(receipt.digest)) {
              socket.write(`${JSON.stringify(receipt)}\n`);
            }
          }
          if (parsed.op === "write" && typeof parsed.line === "string") {
            if (!parsed.delivery || deliveries.begin(parsed.delivery, parsed.line)) writeAgentLine(parsed.line);
          }
        } catch {
          // Malformed frame: drop it; the daemon's delivery loop re-sends.
        }
      }
      if (bufferedBytes > DELIVERY_FRAME_MAX_BYTES) socket.destroy();
    });
    socket.on("error", () => undefined);
  });
  server.on("error", (err) => {
    // Without the socket the runtime still runs but can never hear the
    // daemon — record the fact so the driver can refuse-and-rotate instead
    // of queueing messages into a black hole.
    status.socketError = String((err as Error)?.message ?? err);
    status.at = Date.now();
    writeStatus(cfg.statusPath, status);
  });
  const previousMask = process.umask(0o077);
  try {
    server.listen(cfg.socketPath, () => chmodSync(cfg.socketPath, 0o600));
  } finally {
    process.umask(previousMask);
  }

  /**
   * One outbound line: session log FIRST (the host is the log's single
   * writer, both directions — the daemon's tail skips outbound lines by
   * exact match in send order), then agent stdin.
   */
  function writeAgentLine(line: string): void {
    try {
      appendFileSync(cfg.sessionLogPath, `${line}\n`);
    } catch {
      // Log append is observation plumbing; the delivery still happens.
    }
    if (child.stdin && !child.stdin.destroyed && child.stdin.writable) {
      child.stdin.write(`${line}\n`);
    }
  }

  for (const line of cfg.bootLines) writeAgentLine(line);
}
