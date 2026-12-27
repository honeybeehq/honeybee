import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { formatThreadWriterLockedDetail, openCoreStore, THREAD_WRITER_LOCKED_DETAIL_PREFIX, THREAD_WRITER_LOCKED_RETRYING_DETAIL, threadWriterLockedStoppedDetail, threadWriterLockState, type ThreadWriterLockHolderDetail } from "../../core/src/index.ts";
import { LoopPacer } from "../../core/src/loopPacer.ts";
import { makeOrigin } from "../../driver-cell/tests/helpers.ts";
import { inspectProcess, sameProcess, type ProcessInspection } from "../../driver-hsr/src/psutil.ts";
import { HiveDaemon } from "../src/daemon.ts";
import { loadNodeConfig } from "../src/config.ts";
import { DaemonCore } from "../src/loops.ts";
import { appBundleName, describeProcessApp, findLockHoldersAsync, inspectThreadWriterLock, parseLsofOutput, parseProcLocks, ThreadWriterLockResolverQueue } from "../src/threadWriterLock.ts";
import type { AuditTailResult, SpawnResult, ViewResult } from "../src/protocol.ts";
import { FakeDriver, makeDaemonDir, startDaemon, waitFor } from "./helpers.ts";

function writeStandInCodex(path: string): void {
  writeFileSync(path, `
import { createInterface } from "node:readline";
import { existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const home = process.env.CODEX_HOME;
const locksDir = join(home, "thread-writer-locks");
mkdirSync(locksDir, { recursive: true });
const delayMs = Number(process.env.STANDIN_RESUME_DELAY_MS ?? "0");
const beforeResumeMs = Number(process.env.STANDIN_BEFORE_RESUME_MS ?? "0");
const threadIdDefault = process.env.STANDIN_THREAD_ID ?? "thread-lab-apy170";
let heldPath = null;
let heldFd = null;
const emit = (v) => process.stdout.write(JSON.stringify(v) + "\\n");

function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

function acquire(threadId) {
  const lockPath = join(locksDir, threadId + ".lock");
  if (existsSync(lockPath)) {
    const raw = readFileSync(lockPath, "utf8").trim();
    const holder = Number(raw);
    if (raw === "ALWAYS_LOCKED") return false;
    if (Number.isInteger(holder) && holder > 0 && holder !== process.pid && pidAlive(holder)) return false;
  }
  writeFileSync(lockPath, String(process.pid));
  heldFd = openSync(lockPath, "r+");
  heldPath = lockPath;
  return true;
}

function release() {
  if (heldPath) {
    try {
      const cur = Number(readFileSync(heldPath, "utf8").trim());
      if (cur === process.pid) unlinkSync(heldPath);
    } catch {}
  }
}

process.on("SIGTERM", () => { release(); process.exit(0); });
process.on("exit", release);
setInterval(() => {}, 1000);

createInterface({ input: process.stdin }).on("line", (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.method === "initialize") {
    emit({ id: msg.id, result: { userAgent: "standin-codex/1.0" } });
    return;
  }
  if (msg.method === "thread/start") {
    if (!acquire(threadIdDefault)) {
      emit({ id: msg.id, error: { code: -32600, message: "thread " + threadIdDefault + " already has an active writer" } });
      return;
    }
    emit({ id: msg.id, result: { thread: { id: threadIdDefault } } });
    return;
  }
  if (msg.method === "thread/resume") {
    const threadId = msg.params.threadId;
    const run = () => {
      if (!acquire(threadId)) {
        emit({ id: msg.id, error: { code: -32600, message: "thread " + threadId + " already has an active writer" } });
        return;
      }
      const finish = () => emit({ id: msg.id, result: { thread: { id: threadId } } });
      if (delayMs > 0) setTimeout(finish, delayMs);
      else finish();
    };
    if (beforeResumeMs > 0) setTimeout(run, beforeResumeMs);
    else run();
    return;
  }
  if (msg.method === "turn/start") {
    emit({ id: msg.id, result: { turn: { id: "turn-1" } } });
    emit({ method: "turn/started", params: { threadId: msg.params.threadId, turn: { id: "turn-1" } } });
    setTimeout(() => emit({ method: "turn/completed", params: { threadId: msg.params.threadId, turn: { id: "turn-1", status: "completed" } } }), 30);
  }
});
`);
}

function killPid(pid: number | undefined): void {
  if (!pid || pid <= 0) return;
  try { process.kill(-pid, "SIGKILL"); } catch {}
  try { process.kill(pid, "SIGKILL"); } catch {}
}

test("parseProcLocks and parseLsofOutput extract holder pids cleanly", () => {
  const dev = (0x09n << 8n) | 0x02n;
  const locks = [
    "1: POSIX  ADVISORY  WRITE 111 09:02:100 0 EOF",
    "2: FLOCK  ADVISORY  WRITE 222 09:02:200 0 EOF",
    "3: FLOCK  ADVISORY  WRITE 333 08:01:200 0 EOF",
  ].join("\n");
  assert.deepEqual(parseProcLocks(locks, dev, 200n), [222]);
  assert.deepEqual(parseLsofOutput("p4123\ncCodex\\x20App\nf14\nn/tmp/a.lock\np5123\ncnode\n"), [
    { pid: 4123, comm: "Codex App" },
    { pid: 5123, comm: "node" },
  ]);
});

for (const mode of ["clean_stop", "null_pid_crash", "already_stopped_gen2"] as const) {
  test(`APY-170 Cell Codex restart recovery: ${mode}`, { timeout: 60_000 }, async () => {
    const root = mkdtempSync(join(tmpdir(), `hb-apy170-${mode}-`));
    const codexHome = join(root, "codex-home");
    const labHome = join(root, "lab-home");
    mkdirSync(join(codexHome, "thread-writer-locks"), { recursive: true });
    mkdirSync(labHome, { recursive: true });
    const standIn = join(root, "standin-codex.mjs");
    writeStandInCodex(standIn);
    const origin = makeOrigin(join(root, "origin"));
    const rig = makeDaemonDir({
      agents: {
        codex: {
          command: process.execPath,
          args: [standIn],
          adapter: "codex",
          env: { CODEX_HOME: codexHome, HOME: labHome, STANDIN_RESUME_DELAY_MS: "1200" },
        },
      },
      bootHangTimeoutMs: 15_000,
      tickMs: 40,
      idleWindowMs: 0,
    });
    const trackedPids = new Set<number>();
    let d1: Awaited<ReturnType<typeof startDaemon>> | undefined;
    let d2: Awaited<ReturnType<typeof startDaemon>> | undefined;
    try {
      d1 = await startDaemon(rig.dir, {
        platform: process.platform,
        env: { HIVE_TEST_REAP_RUNTIMES_ON_SHUTDOWN: "0", HOME: labHome },
      });
      const c1 = await d1.client();
      const spawned = await c1.request<SpawnResult>("spawn", {
        name: `apy170-${mode}`,
        agent: "codex",
        substrate: "cell",
        cwd: origin.repo,
        cell: { originRepo: origin.repo },
      });
      const beeId = spawned.beeId;
      await waitFor(async () => {
        const v = await c1.request<ViewResult>("view", { beeId });
        return v.runtime?.state === "idle" && v.bee?.providerSessionId ? v : null;
      }, "gen1 idle", 30_000);
      await c1.request("stop", { beeId });
      await waitFor(async () => (await c1.request<ViewResult>("view", { beeId })).runtime?.state === "stopped", "gen1 stopped", 15_000);

      await c1.request("send", { beeId, body: "revive gen2", urgency: "next" });
      const statusPath = join(rig.dir, "runners", `${beeId}.2.status.json`);
      const lockPath = join(codexHome, "thread-writer-locks", "thread-lab-apy170.lock");
      await waitFor(() => existsSync(statusPath) && existsSync(lockPath), "gen2 holding lock", 15_000, 20);
      const status = JSON.parse(readFileSync(statusPath, "utf8"));
      trackedPids.add(status.hostPid);
      if (status.agentPid) trackedPids.add(status.agentPid);
      c1.close();

      d1.proc.kill("SIGTERM");
      await waitFor(() => d1!.proc.exitCode !== null || d1!.proc.signalCode !== null, "d1 stopped", 10_000);

      const db = new DatabaseSync(d1.storePath);
      const row = db.prepare("SELECT pid, pid_started_at FROM runtimes WHERE bee_id = ? AND generation = 2").get(beeId) as { pid: number | null; pid_started_at: number | null };
      assert.equal(row.pid, status.hostPid);
      assert.ok(row.pid_started_at != null);
      if (mode === "null_pid_crash") {
        db.prepare("UPDATE runtimes SET pid = NULL, pid_started_at = NULL, process_identity = NULL WHERE bee_id = ? AND generation = 2").run(beeId);
      } else if (mode === "already_stopped_gen2") {
        db.prepare("UPDATE runtimes SET state = 'stopped', exit_cause = 'machine_restart', pid = NULL, pid_started_at = NULL, process_identity = NULL WHERE bee_id = ? AND generation = 2").run(beeId);
      }
      db.close();

      d2 = await startDaemon(rig.dir, {
        platform: process.platform,
        env: { HIVE_TEST_REAP_RUNTIMES_ON_SHUTDOWN: "1", HOME: labHome },
      });
      const c2 = await d2.client();
      const ready = await waitFor(async () => {
        const v = await c2.request<ViewResult>("view", { beeId });
        return v.runtime?.state === "idle" && v.view.flags.length === 0 ? v : null;
      }, "recovered idle", 20_000, 40);
      c2.close();

      if (mode === "already_stopped_gen2") {
        assert.equal(ready.runtime?.generation, 3);
        const oldHost = inspectProcess(status.hostPid);
        assert.ok(oldHost.kind === "gone" || (oldHost.kind === "present" && oldHost.state === "zombie"));
      } else {
        assert.equal(ready.runtime?.generation, 2);
        assert.equal(ready.runtime?.pid, status.hostPid);
      }
    } finally {
      if (d2) await d2.stop().catch(() => {});
      for (const pid of trackedPids) killPid(pid);
      rig.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });
}

test("non-Codex stub harness ends an orphaned older generation before starting the next generation", { timeout: 30_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), "hb-apy170-stub-"));
  const labHome = join(root, "lab-home");
  mkdirSync(labHome, { recursive: true });
  const rig = makeDaemonDir({ bootHangTimeoutMs: 15_000, tickMs: 40, idleWindowMs: 0 });
  const trackedPids = new Set<number>();
  let d1: Awaited<ReturnType<typeof startDaemon>> | undefined;
  let d2: Awaited<ReturnType<typeof startDaemon>> | undefined;
  try {
    d1 = await startDaemon(rig.dir, {
      platform: process.platform,
      env: { HIVE_TEST_REAP_RUNTIMES_ON_SHUTDOWN: "0", HOME: labHome },
    });
    const c1 = await d1.client();
    const spawned = await c1.request<SpawnResult>("spawn", { name: "stub-orphan", agent: "stub", cwd: root });
    const beeId = spawned.beeId;
    await waitFor(async () => (await c1.request<ViewResult>("view", { beeId })).runtime?.state === "idle", "gen1 idle", 15_000);
    const status = JSON.parse(readFileSync(join(rig.dir, "runners", `${beeId}.1.status.json`), "utf8"));
    trackedPids.add(status.hostPid);
    if (status.agentPid) trackedPids.add(status.agentPid);
    c1.close();
    d1.proc.kill("SIGTERM");
    await waitFor(() => d1!.proc.exitCode !== null || d1!.proc.signalCode !== null, "d1 stopped", 10_000);

    const db = new DatabaseSync(d1.storePath);
    db.prepare("UPDATE runtimes SET state = 'stopped', exit_cause = 'machine_restart', pid = NULL, pid_started_at = NULL, process_identity = NULL WHERE bee_id = ? AND generation = 1").run(beeId);
    db.close();

    d2 = await startDaemon(rig.dir, {
      platform: process.platform,
      env: { HIVE_TEST_REAP_RUNTIMES_ON_SHUTDOWN: "1", HOME: labHome },
    });
    const c2 = await d2.client();
    await c2.request("send", { beeId, body: "start gen 2", urgency: "next" });
    const gen2 = await waitFor(async () => {
      const v = await c2.request<ViewResult>("view", { beeId });
      return v.runtime?.generation === 2 && v.runtime?.state === "idle" ? v : null;
    }, "gen2 idle", 15_000, 40);
    c2.close();
    assert.notEqual(gen2.runtime?.pid, status.hostPid);
    const oldHost = inspectProcess(status.hostPid);
    assert.ok(oldHost.kind === "gone" || (oldHost.kind === "present" && oldHost.state === "zombie"));
  } finally {
    if (d2) await d2.stop().catch(() => {});
    for (const pid of trackedPids) killPid(pid);
    rig.cleanup();
    rmSync(root, { recursive: true, force: true });
  }
});

test("thread_writer_locked names foreign app and pid, leaves it alive, and reports unknown holder plainly", { timeout: 60_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), "hb-apy170-foreign-"));
  const codexHome = join(root, "codex-home");
  const labHome = join(root, "lab-home");
  mkdirSync(join(codexHome, "thread-writer-locks"), { recursive: true });
  mkdirSync(labHome, { recursive: true });
  const standIn = join(root, "standin-codex.mjs");
  writeStandInCodex(standIn);
  const rig = makeDaemonDir({
    agents: {
      codex: {
        command: process.execPath,
        args: [standIn],
        adapter: "codex",
        env: { CODEX_HOME: codexHome, HOME: labHome },
      },
    },
    bootHangTimeoutMs: 15_000,
    tickMs: 40,
    idleWindowMs: 0,
  });
  let holder: ReturnType<typeof spawn> | undefined;
  let d: Awaited<ReturnType<typeof startDaemon>> | undefined;
  try {
    d = await startDaemon(rig.dir, {
      platform: process.platform,
      env: { HOME: labHome },
    });
    const client = await d.client();
    const spawned = await client.request<SpawnResult>("spawn", { name: "foreign-lock", agent: "codex", cwd: root });
    const beeId = spawned.beeId;
    await waitFor(async () => {
      const v = await client.request<ViewResult>("view", { beeId });
      return v.runtime?.state === "idle" && v.bee?.providerSessionId ? v : null;
    }, "gen1 idle", 15_000);
    await client.request("stop", { beeId });
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId })).runtime?.state === "stopped", "gen1 stopped", 15_000);

    const lockPath = join(codexHome, "thread-writer-locks", "thread-lab-apy170.lock");
    holder = spawn(process.execPath, ["-e", `
      const fs = require("node:fs");
      fs.writeFileSync(process.argv[1], String(process.pid));
      const fd = fs.openSync(process.argv[1], "r+");
      setInterval(() => { void fd; }, 1000);
    `, lockPath], { stdio: "ignore" });
    await waitFor(() => existsSync(lockPath) && readFileSync(lockPath, "utf8").trim() === String(holder!.pid), "foreign holder lock", 5000);
    const holderObsBefore = inspectProcess(holder.pid!);
    assert.equal(holderObsBefore.kind, "present");

    await client.request("send", { beeId, body: "try while foreign holds lock", urgency: "next" });
    await waitFor(async () => {
      const v = await client.request<ViewResult>("view", { beeId });
      return v.runtime?.generation === 2 && v.runtime?.state === "stopped" && v.view.flags.includes("resource_blocked") ? v : null;
    }, "foreign lock flagged", 15_000, 40);
    const viewForeign = await client.request<ViewResult>("view", { beeId });
    const auditForeign = await client.request<AuditTailResult>("audit.tail", { beeId, limit: 100 });
    const foreignDetail = String((auditForeign.rows.findLast((r) => r.kind === "flag.set")?.payload as { flag?: { detail?: string } })?.flag?.detail ?? "");
    assert.ok(foreignDetail.startsWith(`${THREAD_WRITER_LOCKED_DETAIL_PREFIX} retrying:`));
    assert.ok(foreignDetail.includes(`pid ${holder.pid}`), `expected pid ${holder.pid} in ${foreignDetail}`);
    assert.equal(foreignDetail.includes("thread-lab-apy170"), false);
    assert.equal(viewForeign.view.threadWriterLock, "retrying");
    assert.equal(threadWriterLockState({ flag: "resource_blocked", detail: foreignDetail }), "retrying");
    const holderObsAfter = inspectProcess(holder.pid!);
    assert.ok(holderObsBefore.kind === "present" && sameProcess({ pid: holder.pid!, birth: holderObsBefore.birth, bootId: holderObsBefore.bootId }, holderObsAfter));

    killPid(holder.pid);
    await waitFor(() => inspectProcess(holder!.pid!).kind === "gone", "foreign holder killed", 5000);
    writeFileSync(lockPath, "ALWAYS_LOCKED");

    await client.request("revive", { beeId });
    await waitFor(async () => {
      const v = await client.request<ViewResult>("view", { beeId });
      return v.runtime?.generation === 3 && v.runtime?.state === "stopped" && v.view.flags.includes("resource_blocked") ? v : null;
    }, "unknown lock flagged", 15_000, 40);
    const auditUnknown = await client.request<AuditTailResult>("audit.tail", { beeId, limit: 100 });
    const unknownDetail = String((auditUnknown.rows.findLast((r) => r.kind === "flag.set")?.payload as { flag?: { detail?: string } })?.flag?.detail ?? "");
    assert.ok(unknownDetail.startsWith(`${THREAD_WRITER_LOCKED_DETAIL_PREFIX} retrying:`));
    assert.match(unknownDetail, /could not be determined/);
    assert.doesNotMatch(unknownDetail, /another Codex app/);
    client.close();
  } finally {
    killPid(holder?.pid);
    if (d) await d.stop().catch(() => {});
    rig.cleanup();
    rmSync(root, { recursive: true, force: true });
  }
});

test("inspectThreadWriterLock proves own earlier runner and refuses unverified, foreign, other-hive, other-session, newer-gen, and protected runners", () => {
  const root = mkdtempSync(join(tmpdir(), "hb-twl-safety-"));
  const runnersDir = join(root, "runners");
  mkdirSync(runnersDir, { recursive: true });
  const sleeper = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore" });
  try {
    const obs = inspectProcess(sleeper.pid!);
    assert.equal(obs.kind, "present");
    if (obs.kind !== "present") throw new Error("sleeper not inspectable");
    const fakeLock = join(root, "t.lock");
    writeFileSync(fakeLock, "");
    const findHolders = () => [{ pid: sleeper.pid!, app: "codex" }];

    const writeRunner = (dir: string, beeId: string, gen: number, status: Record<string, unknown>, configStatusPath?: string) => {
      const statusPath = join(dir, `${beeId}.${gen}.status.json`);
      writeFileSync(join(dir, `${beeId}.${gen}.json`), JSON.stringify({ beeId, generation: gen, statusPath: configStatusPath ?? statusPath }));
      writeFileSync(statusPath, JSON.stringify(status));
    };

    writeRunner(runnersDir, "bee-ok", 1, {
      hostPid: sleeper.pid,
      hostBirth: obs.birth,
      hostBootId: obs.bootId,
      agentPid: sleeper.pid,
      agentBirth: obs.birth,
      agentBootId: obs.bootId,
      beeId: "bee-ok",
      generation: 1,
      at: Date.now(),
    });
    const own = inspectThreadWriterLock({
      beeId: "bee-ok",
      generation: 2,
      currentHostPid: null,
      currentAgentPid: null,
      runnersDir,
      priorGenerations: [1],
      canEndPriorRunner: () => ({ allowed: true }),
      lockPath: fakeLock,
      findHolders,
    });
    assert.equal(own.kind, "own_runner");

    const protectedRes = inspectThreadWriterLock({
      beeId: "bee-ok",
      generation: 2,
      currentHostPid: null,
      currentAgentPid: null,
      runnersDir,
      priorGenerations: [1],
      canEndPriorRunner: () => ({ allowed: false, reason: "active_handover" }),
      lockPath: fakeLock,
      findHolders,
    });
    assert.equal(protectedRes.kind, "unverified_own_runner");
    if (protectedRes.kind === "unverified_own_runner") assert.equal(protectedRes.reason, "active_handover");

    const newerRes = inspectThreadWriterLock({
      beeId: "bee-ok",
      generation: 1,
      currentHostPid: null,
      currentAgentPid: null,
      runnersDir,
      priorGenerations: [1, 2],
      canEndPriorRunner: () => ({ allowed: true }),
      lockPath: fakeLock,
      findHolders,
    });
    assert.equal(newerRes.kind, "foreign_holder");

    const otherSession = inspectThreadWriterLock({
      beeId: "bee-different",
      generation: 2,
      currentHostPid: null,
      currentAgentPid: null,
      runnersDir,
      priorGenerations: [1],
      canEndPriorRunner: () => ({ allowed: true }),
      lockPath: fakeLock,
      findHolders,
    });
    assert.equal(otherSession.kind, "foreign_holder");

    writeRunner(runnersDir, "bee-legacy", 1, {
      hostPid: sleeper.pid,
      agentPid: sleeper.pid,
      beeId: "bee-legacy",
      generation: 1,
      at: Date.now(),
    });
    const legacyRes = inspectThreadWriterLock({
      beeId: "bee-legacy",
      generation: 2,
      currentHostPid: null,
      currentAgentPid: null,
      runnersDir,
      priorGenerations: [1],
      canEndPriorRunner: () => ({ allowed: true }),
      lockPath: fakeLock,
      findHolders,
    });
    assert.equal(legacyRes.kind, "unverified_own_runner");
    if (legacyRes.kind === "unverified_own_runner") assert.equal(legacyRes.reason, "missing_birth");

    const wrongBirth = process.platform === "darwin" ? "darwin:1:0" : "linux:1";
    writeRunner(runnersDir, "bee-reused", 1, {
      hostPid: sleeper.pid,
      hostBirth: wrongBirth,
      hostBootId: obs.bootId,
      beeId: "bee-reused",
      generation: 1,
      at: Date.now(),
    });
    const reusedRes = inspectThreadWriterLock({
      beeId: "bee-reused",
      generation: 2,
      currentHostPid: null,
      currentAgentPid: null,
      runnersDir,
      priorGenerations: [1],
      canEndPriorRunner: () => ({ allowed: true }),
      lockPath: fakeLock,
      findHolders,
    });
    assert.equal(reusedRes.kind, "unverified_own_runner");
    if (reusedRes.kind === "unverified_own_runner") assert.equal(reusedRes.reason, "pid_reused");

    writeRunner(runnersDir, "bee-other-hive", 1, {
      hostPid: sleeper.pid,
      hostBirth: obs.birth,
      hostBootId: obs.bootId,
      beeId: "bee-other-hive",
      generation: 1,
      at: Date.now(),
    }, join(root, "elsewhere", "bee-other-hive.1.status.json"));
    const otherHiveRes = inspectThreadWriterLock({
      beeId: "bee-other-hive",
      generation: 2,
      currentHostPid: null,
      currentAgentPid: null,
      runnersDir,
      priorGenerations: [1],
      canEndPriorRunner: () => ({ allowed: true }),
      lockPath: fakeLock,
      findHolders,
    });
    assert.equal(otherHiveRes.kind, "unverified_own_runner");
    if (otherHiveRes.kind === "unverified_own_runner") assert.equal(otherHiveRes.reason, "hive_dir_mismatch");
  } finally {
    killPid(sleeper.pid);
    rmSync(root, { recursive: true, force: true });
  }
});

test("daemon canEndPriorRunner refuses during active move, active handoff, and pending handover", () => {
  const rig = makeDaemonDir();
  const store = openCoreStore(join(rig.dir, "core.sqlite3"), { ephemeral: true });
  try {
    const { bee } = store.createBee({ id: "bee-guard", name: "bee-guard", agent: "stub", substrate: "hsr", cwd: rig.dir });
    const daemon = new HiveDaemon(loadNodeConfig(rig.dir));
    const internals = daemon as unknown as {
      store: typeof store;
      canEndPriorRunner(beeId: string): { allowed: boolean; reason?: string };
    };
    internals.store = store;
    assert.deepEqual(internals.canEndPriorRunner(bee.id), { allowed: true });

    store.setHandover({ fromSha: "a", toSha: "b", fromPid: 1, at: Date.now(), runtimes: [], result: null });
    assert.deepEqual(internals.canEndPriorRunner(bee.id), { allowed: false, reason: "active_handover" });
    store.setHandover({ fromSha: "a", toSha: "b", fromPid: 1, at: Date.now(), runtimes: [], result: { at: Date.now(), bootPid: 2, runningSha: "b", expected: 0, adopted: 0, degraded: 0, missing: [], reverted: false } });
    assert.deepEqual(internals.canEndPriorRunner(bee.id), { allowed: true });

    const db = (store as unknown as { db: DatabaseSync }).db;
    db.prepare("UPDATE bees SET active_move_id = 'move-1' WHERE id = ?").run(bee.id);
    assert.deepEqual(internals.canEndPriorRunner(bee.id), { allowed: false, reason: "active_move" });
    db.prepare("UPDATE bees SET active_move_id = NULL, active_handoff_id = 'handoff-1' WHERE id = ?").run(bee.id);
    assert.deepEqual(internals.canEndPriorRunner(bee.id), { allowed: false, reason: "active_handoff" });
  } finally {
    store.close();
    rig.cleanup();
  }
});

test("daemon ends own earlier runner holding Codex lock on thread_writer_locked and retries to idle", { timeout: 45_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), "hb-apy170-twl-own-"));
  const codexHome = join(root, "codex-home");
  const labHome = join(root, "lab-home");
  mkdirSync(join(codexHome, "thread-writer-locks"), { recursive: true });
  mkdirSync(labHome, { recursive: true });
  const standIn = join(root, "standin-codex.mjs");
  writeStandInCodex(standIn);
  const rig = makeDaemonDir({
    agents: {
      codex: {
        command: process.execPath,
        args: [standIn],
        adapter: "codex",
        env: { CODEX_HOME: codexHome, HOME: labHome, STANDIN_BEFORE_RESUME_MS: "350" },
      },
    },
    bootHangTimeoutMs: 15_000,
    tickMs: 40,
    idleWindowMs: 0,
  });
  let orphan: ReturnType<typeof spawn> | undefined;
  let d: Awaited<ReturnType<typeof startDaemon>> | undefined;
  try {
    d = await startDaemon(rig.dir, {
      platform: process.platform,
      env: { HOME: labHome },
    });
    const client = await d.client();
    const spawned = await client.request<SpawnResult>("spawn", { name: "own-lock-holder", agent: "codex", cwd: root });
    const beeId = spawned.beeId;
    await waitFor(async () => {
      const v = await client.request<ViewResult>("view", { beeId });
      return v.runtime?.state === "idle" && v.bee?.providerSessionId ? v : null;
    }, "gen1 idle", 15_000);
    await client.request("stop", { beeId });
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId })).runtime?.state === "stopped", "gen1 stopped", 15_000);

    const lockPath = join(codexHome, "thread-writer-locks", "thread-lab-apy170.lock");
    orphan = spawn(process.execPath, ["-e", `
      const fs = require("node:fs");
      const lockPath = process.argv[1];
      fs.writeFileSync(lockPath, String(process.pid));
      const fd = fs.openSync(lockPath, "r+");
      process.on("SIGTERM", () => { try { fs.unlinkSync(lockPath); } catch {} process.exit(0); });
      setInterval(() => { void fd; }, 1000);
    `, lockPath], { detached: true, stdio: "ignore" });
    await waitFor(() => existsSync(lockPath) && readFileSync(lockPath, "utf8").trim() === String(orphan!.pid), "orphan lock created", 5000);
    const orphanObs = inspectProcess(orphan.pid!);
    assert.equal(orphanObs.kind, "present");
    if (orphanObs.kind !== "present") throw new Error("orphan not inspectable");

    const statusPath = join(rig.dir, "runners", `${beeId}.1.status.json`);
    const configPath = join(rig.dir, "runners", `${beeId}.1.json`);
    const originalStatus = readFileSync(statusPath, "utf8");
    writeFileSync(configPath, JSON.stringify({ beeId, generation: 1, statusPath }));
    writeFileSync(statusPath, originalStatus);

    await client.request("send", { beeId, body: "wake while gen1 lock appears after launch", urgency: "next" });
    await waitFor(() => existsSync(join(rig.dir, "runners", `${beeId}.2.status.json`)), "gen2 launched", 10_000, 10);
    writeFileSync(statusPath, JSON.stringify({
      hostPid: orphan.pid,
      hostBirth: orphanObs.birth,
      hostBootId: orphanObs.bootId,
      agentPid: orphan.pid,
      agentBirth: orphanObs.birth,
      agentBootId: orphanObs.bootId,
      beeId,
      generation: 1,
      at: Date.now(),
    }));

    const recovered = await waitFor(async () => {
      const v = await client.request<ViewResult>("view", { beeId });
      return (v.runtime?.generation ?? 0) >= 3 && v.runtime?.state === "idle" && v.view.flags.length === 0 ? v : null;
    }, "recovered after thread_writer_locked ended own earlier runner", 20_000, 40);
    assert.ok(recovered.runtime && recovered.runtime.generation >= 3);
    const logText = readFileSync(join(rig.dir, "hived.log"), "utf8");
    assert.ok(logText.includes("thread_writer_locked.ended_own_runner"), "expected thread_writer_locked.ended_own_runner in hived.log");
    const orphanAfter = inspectProcess(orphan.pid!);
    assert.ok(orphanAfter.kind === "gone" || (orphanAfter.kind === "present" && orphanAfter.state === "zombie"));
    client.close();
  } finally {
    killPid(orphan?.pid);
    if (d) await d.stop().catch(() => {});
    rig.cleanup();
    rmSync(root, { recursive: true, force: true });
  }
});

test("thread_writer_locked preserves foreign holder app and pid across retries_stopped transition", () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-twl-stopped-"));
  const store = openCoreStore(join(dir, "core.sqlite3"), { ephemeral: true, threadWriterLockRetryWindowMs: 1_000 });
  try {
    const { bee } = store.createBee({ id: "b-stop", name: "b-stop", agent: "codex", substrate: "hsr", cwd: dir });
    const retrying = store.threadWriterLockDetail(bee.id, Date.now(), { kind: "foreign", app: "Codex.app", pid: 4242 });
    assert.equal(retrying, "thread_writer_locked: retrying: thread is held by Codex.app (pid 4242) — close it there");
    store.setFlag(bee.id, "resource_blocked", retrying);
    assert.equal(store.view(bee.id).threadWriterLock, "retrying");
    store.markThreadWriterLockRetriesStopped(bee.id);
    const stoppedFlag = store.activeFlags(bee.id)[0]!;
    assert.equal(stoppedFlag.detail, "thread_writer_locked: retries_stopped: thread is held by Codex.app (pid 4242) — close it there, then send a message or try again");
    assert.equal(store.view(bee.id).threadWriterLock, "retries_stopped");

    const unknown = store.threadWriterLockDetail(bee.id, Date.now(), { kind: "unknown" });
    assert.match(unknown, /^thread_writer_locked: retrying:.*could not be determined/);
    assert.doesNotMatch(unknown, /another Codex app/);
    store.setFlag(bee.id, "resource_blocked", unknown);
    store.markThreadWriterLockRetriesStopped(bee.id);
    const stoppedUnknown = store.activeFlags(bee.id)[0]!;
    assert.match(stoppedUnknown.detail, /^thread_writer_locked: retries_stopped:.*could not be determined/);
    assert.doesNotMatch(stoppedUnknown.detail, /another Codex app/);
    assert.equal(store.view(bee.id).threadWriterLock, "retries_stopped");
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("threadWriterLockedStoppedDetail matches formatThreadWriterLockedDetail for every holder kind without duplicate suffixes", () => {
  const holders: ThreadWriterLockHolderDetail[] = [
    { kind: "ended_own_runner" },
    { kind: "foreign", app: "Visual Studio Code.app", pid: 777 },
    { kind: "foreign", app: null, pid: 778 },
    { kind: "unverified", app: "codex", pid: 779, reason: "missing_birth" },
    { kind: "unknown" },
  ];
  for (const holder of holders) {
    const retrying = formatThreadWriterLockedDetail("retrying", holder);
    const expectedStopped = formatThreadWriterLockedDetail("retries_stopped", holder);
    const converted = threadWriterLockedStoppedDetail(retrying);
    assert.equal(converted, expectedStopped);
    assert.equal(converted.includes("— retrying —"), false);
  }
});

test("appBundleName and macOS describeProcessApp preserve spaces in application paths", () => {
  assert.equal(appBundleName("/Applications/Visual Studio Code.app/Contents/MacOS/Electron"), "Visual Studio Code.app");
  assert.equal(appBundleName("/Applications/Codex.app/Contents/Resources/codex"), "Codex.app");
  if (process.platform !== "darwin") return;
  const dir = mkdtempSync(join(tmpdir(), "hb-app-spaces-"));
  const macosDir = join(dir, "Visual Studio Code.app", "Contents", "MacOS");
  mkdirSync(macosDir, { recursive: true });
  const exe = join(macosDir, "Code Helper");
  copyFileSync(process.execPath, exe);
  const child = spawn(exe, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  try {
    assert.equal(describeProcessApp(child.pid!), "Visual Studio Code.app");
  } finally {
    killPid(child.pid);
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Claude daemon restart while booting adopts same generation, reaches idle, and delivers mail", { timeout: 30_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), "hb-claude-restart-"));
  const labHome = join(root, "lab-home");
  mkdirSync(labHome, { recursive: true });
  const fakeClaude = join(root, "fake-claude.mjs");
  const seenFile = join(root, "seen.jsonl");
  writeFileSync(fakeClaude, `
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
createInterface({ input: process.stdin }).on("line", (line) => {
  appendFileSync(${JSON.stringify(seenFile)}, line + "\\n");
  const msg = JSON.parse(line);
  if (msg.type === "user") {
    process.stdout.write(JSON.stringify({ type: "system", subtype: "init", session_id: "claude-daemon-1" }) + "\\n");
    process.stdout.write(JSON.stringify({ type: "result", subtype: "success", result: "done" }) + "\\n");
  }
});
setInterval(() => {}, 1000);
`);
  const rig = makeDaemonDir({
    agents: {
      claude: {
        command: process.execPath,
        args: [fakeClaude],
        adapter: "claude",
        env: { HOME: labHome },
      },
    },
    bootHangTimeoutMs: 8_000,
    tickMs: 40,
    idleWindowMs: 0,
  });
  const trackedPids = new Set<number>();
  let d1: Awaited<ReturnType<typeof startDaemon>> | undefined;
  let d2: Awaited<ReturnType<typeof startDaemon>> | undefined;
  try {
    d1 = await startDaemon(rig.dir, {
      platform: process.platform,
      env: { HIVE_TEST_REAP_RUNTIMES_ON_SHUTDOWN: "0", HOME: labHome },
    });
    const c1 = await d1.client();
    const spawned = await c1.request<SpawnResult>("spawn", { name: "claude-boot-adopt", agent: "claude", cwd: root });
    const beeId = spawned.beeId;
    const statusPath = join(rig.dir, "runners", `${beeId}.1.status.json`);
    await waitFor(() => existsSync(statusPath) && JSON.parse(readFileSync(statusPath, "utf8")).agentPid > 0, "claude runner live", 10_000, 15);
    const status = JSON.parse(readFileSync(statusPath, "utf8"));
    trackedPids.add(status.hostPid);
    trackedPids.add(status.agentPid);
    c1.close();
    d1.proc.kill("SIGTERM");
    await waitFor(() => d1!.proc.exitCode !== null || d1!.proc.signalCode !== null, "d1 stopped", 10_000);

    const db = new DatabaseSync(d1.storePath);
    db.prepare("UPDATE runtimes SET state = 'booting', boot_evidence = NULL WHERE bee_id = ? AND generation = 1").run(beeId);
    db.close();

    d2 = await startDaemon(rig.dir, {
      platform: process.platform,
      env: { HIVE_TEST_REAP_RUNTIMES_ON_SHUTDOWN: "1", HOME: labHome },
    });
    const c2 = await d2.client();
    const ready = await waitFor(async () => {
      const v = await c2.request<ViewResult>("view", { beeId });
      return v.runtime?.state === "idle" ? v : null;
    }, "claude gen1 idle after restart", 10_000, 40);
    assert.equal(ready.runtime?.generation, 1);
    assert.equal(ready.runtime?.pid, status.hostPid);

    await c2.request("send", { beeId, body: "deliver after claude adopt", urgency: "next" });
    await waitFor(() => existsSync(seenFile) && readFileSync(seenFile, "utf8").includes("deliver after claude adopt"), "claude received mail", 10_000, 40);
    await waitFor(async () => {
      const v = await c2.request<ViewResult>("view", { beeId });
      return v.runtime?.generation === 1 && v.runtime?.state === "idle" && v.bee?.providerSessionId === "claude-daemon-1" ? v : null;
    }, "claude finished turn on gen1", 10_000, 40);
    c2.close();
  } finally {
    if (d2) await d2.stop().catch(() => {});
    for (const pid of trackedPids) killPid(pid);
    rig.cleanup();
    rmSync(root, { recursive: true, force: true });
  }
});

test("inspectThreadWriterLock walks bounded ancestors to match a child of our verified agent and rejects unrelated children", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-twl-child-"));
  const runnersDir = join(dir, "runners");
  mkdirSync(runnersDir, { recursive: true });
  const childPidFile = join(dir, "child.pid");
  const agent = spawn(process.execPath, ["-e", `
    const cp = require("node:child_process");
    const fs = require("node:fs");
    const child = cp.spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
    fs.writeFileSync(process.argv[1], String(child.pid));
    setInterval(() => {}, 1000);
  `, childPidFile], { detached: true, stdio: "ignore" });
  const stranger = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore" });
  try {
    await waitFor(() => existsSync(childPidFile) && Number(readFileSync(childPidFile, "utf8")) > 0, "child pid", 5000);
    const childPid = Number(readFileSync(childPidFile, "utf8"));
    const agentObs = inspectProcess(agent.pid!);
    assert.equal(agentObs.kind, "present");
    if (agentObs.kind !== "present") throw new Error("agent not inspectable");
    const statusPath = join(runnersDir, "bee-child.1.status.json");
    writeFileSync(join(runnersDir, "bee-child.1.json"), JSON.stringify({ beeId: "bee-child", generation: 1, statusPath }));
    writeFileSync(statusPath, JSON.stringify({
      hostPid: agent.pid,
      hostBirth: agentObs.birth,
      hostBootId: agentObs.bootId,
      agentPid: agent.pid,
      agentBirth: agentObs.birth,
      agentBootId: agentObs.bootId,
      beeId: "bee-child",
      generation: 1,
      at: Date.now(),
    }));
    const lockPath = join(dir, "t.lock");
    writeFileSync(lockPath, "");

    const matched = inspectThreadWriterLock({
      beeId: "bee-child",
      generation: 2,
      currentHostPid: null,
      currentAgentPid: null,
      runnersDir,
      priorGenerations: [1],
      canEndPriorRunner: () => ({ allowed: true }),
      lockPath,
      findHolders: () => [{ pid: childPid, app: "codex" }],
    });
    assert.equal(matched.kind, "own_runner");

    const foreign = inspectThreadWriterLock({
      beeId: "bee-child",
      generation: 2,
      currentHostPid: null,
      currentAgentPid: null,
      runnersDir,
      priorGenerations: [1],
      canEndPriorRunner: () => ({ allowed: true }),
      lockPath,
      findHolders: () => [{ pid: stranger.pid!, app: "codex" }],
    });
    assert.equal(foreign.kind, "foreign_holder");
  } finally {
    killPid(agent.pid);
    killPid(stranger.pid);
    rmSync(dir, { recursive: true, force: true });
  }
});

test("async lock lookup queue bounds daemon loop latency for 20 locked sessions and handles timeouts and overflow", { timeout: 30_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-twl-async-"));
  const store = openCoreStore(join(dir, "core.sqlite3"), { ephemeral: true });
  const driver = new FakeDriver(() => 10_000);
  driver.autoBoot = false;
  const locks: string[] = [];
  const holders: Array<ReturnType<typeof spawn>> = [];
  const queue = new ThreadWriterLockResolverQueue({ maxConcurrent: 4, maxPending: 32, lookupTimeoutMs: 1_500 });
  const tinyQueue = new ThreadWriterLockResolverQueue({ maxConcurrent: 1, maxPending: 0, lookupTimeoutMs: 80 });
  try {
    const tTimeout = performance.now();
    const stuckPromise = tinyQueue.run<string>(async (activeChildren) => {
      const sleeper = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
      activeChildren.add(sleeper);
      await new Promise(() => {});
      return "never";
    }, "timeout_fallback");
    const overflow = await tinyQueue.run(async () => "never", "overflow_fallback");
    assert.equal(overflow, "overflow_fallback");
    const timedOut = await stuckPromise;
    assert.equal(timedOut, "timeout_fallback");
    assert.ok(performance.now() - tTimeout < 1_000);

    for (let i = 0; i < 20; i++) {
      const lp = join(dir, `lock-${i}.lock`);
      const h = spawn(process.execPath, ["-e", `const fs=require("node:fs"); fs.writeFileSync(process.argv[1],"x"); const fd=fs.openSync(process.argv[1],"r+"); setInterval(()=>void fd,1000);`, lp], { stdio: "ignore" });
      holders.push(h);
      locks.push(lp);
    }
    await waitFor(() => locks.every((p) => existsSync(p)), "20 lock files", 5_000);
    const core = new DaemonCore({
      store,
      driver,
      now: () => 10_000,
      log: () => {},
      policy: { bootHangTimeoutSteps: 60_000, commandsPerStep: 32 },
      resolveThreadWriterLockAsync: (beeId) => {
        const idx = Number(beeId.split("-")[1]);
        return queue.run(async (activeChildren) => {
          const found = await findLockHoldersAsync(locks[idx]!, { activeChildren });
          return found.length > 0 ? { kind: "foreign_holder", app: found[0]!.app, pid: found[0]!.pid } : { kind: "unknown" };
        }, { kind: "unknown" });
      },
    });
    core.boot();
    for (let i = 0; i < 20; i++) {
      store.createBee({ id: `bee-${i}`, name: `bee-${i}`, agent: "codex", substrate: "hsr", cwd: dir });
      store.enqueueCommand("spawn", `bee-${i}`);
    }
    core.step();
    for (let i = 0; i < 20; i++) {
      driver.evidence.push({ beeId: `bee-${i}`, generation: 1, flag: "resource_blocked", action: "set", detail: THREAD_WRITER_LOCKED_RETRYING_DETAIL });
    }
    const t0 = performance.now();
    core.step();
    const stepMs = performance.now() - t0;
    assert.ok(stepMs < 100, `step() blocked for ${stepMs.toFixed(1)}ms on 20 locked sessions`);
    await waitFor(() => {
      core.step();
      let settled = 0;
      for (let i = 0; i < 20; i++) {
        if (store.activeFlags(`bee-${i}`).some((f) => f.detail.includes("pid "))) settled += 1;
      }
      return settled === 20;
    }, "20 async lock lookups settle", 10_000, 20);
  } finally {
    queue.cancelAll();
    tinyQueue.cancelAll();
    for (const h of holders) killPid(h.pid);
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("recoverMissingProcFromStatus keeps inspection_unavailable unresolved at boot instead of marking stopped", async () => {
  const rig = makeDaemonDir();
  const store = openCoreStore(join(rig.dir, "core.sqlite3"), { ephemeral: true });
  const sleeper = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore" });
  try {
    const { bee } = store.createBee({ id: "bee-unavail", name: "bee-unavail", agent: "stub", substrate: "hsr", cwd: rig.dir });
    const runnersDir = join(rig.dir, "runners");
    mkdirSync(runnersDir, { recursive: true });
    const obs = inspectProcess(sleeper.pid!);
    assert.equal(obs.kind, "present");
    if (obs.kind !== "present") throw new Error("sleeper not inspectable");
    const statusPath = join(runnersDir, `${bee.id}.1.status.json`);
    writeFileSync(join(runnersDir, `${bee.id}.1.json`), JSON.stringify({ beeId: bee.id, generation: 1, statusPath }));
    writeFileSync(statusPath, JSON.stringify({
      hostPid: sleeper.pid,
      hostBirth: obs.birth,
      hostBootId: obs.bootId,
      beeId: bee.id,
      generation: 1,
      at: Date.now(),
    }));
    const daemon = new HiveDaemon(loadNodeConfig(rig.dir));
    const owner = daemon as unknown as {
      store: typeof store;
      adoptionCandidates(
        s: typeof store,
        pacer: LoopPacer,
        driver: unknown,
        inspect?: (pid: number) => ProcessInspection,
      ): Promise<unknown[]>;
      adoptSurvivors(s: typeof store, driver: unknown, candidates: unknown[]): Array<{ beeId: string; generation: number }>;
    };
    owner.store = store;
    const fakeDriver = { runnersDirPath: () => runnersDir, adopt: () => false, isDegraded: () => false };
    const candidates = await owner.adoptionCandidates(
      store,
      new LoopPacer(),
      fakeDriver,
      () => ({ kind: "unavailable", reason: "native_observation_failed" }),
    );
    assert.equal(candidates.length, 0);
    const unresolved = owner.adoptSurvivors(store, fakeDriver, candidates);
    assert.deepEqual(unresolved, [{ beeId: bee.id, generation: 1 }]);
    const rec = store.reconcileAtBoot([], unresolved);
    assert.equal(rec.stopped.length, 0);
    assert.equal(store.currentRuntime(bee.id)!.state, "booting");
    const recoveredCandidates = await owner.adoptionCandidates(store, new LoopPacer(), fakeDriver);
    assert.equal(recoveredCandidates.length, 1);
    assert.equal(store.currentRuntime(bee.id)!.pid, sleeper.pid);
  } finally {
    killPid(sleeper.pid);
    store.close();
    rig.cleanup();
  }
});

const hasLinuxBwrap = process.platform === "linux"
  && spawnSync("bwrap", ["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--", "/bin/true"], { stdio: "ignore" }).status === 0;

test("Linux bwrap sandboxed Codex stand-in child holding lock is matched through agentPid and ended", {
  skip: !hasLinuxBwrap,
  timeout: 45_000,
}, async () => {
  const root = mkdtempSync(join(tmpdir(), "hb-bwrap-twl-"));
  const codexHome = join(root, "codex-home");
  const labHome = join(root, "lab-home");
  mkdirSync(join(codexHome, "thread-writer-locks"), { recursive: true });
  mkdirSync(labHome, { recursive: true });
  const standIn = join(root, "standin-codex.mjs");
  writeStandInCodex(standIn);
  const rig = makeDaemonDir({
    agents: {
      codex: {
        command: process.execPath,
        args: [standIn],
        adapter: "codex",
        env: { CODEX_HOME: codexHome, HOME: labHome, STANDIN_BEFORE_RESUME_MS: "350" },
      },
    },
    bootHangTimeoutMs: 15_000,
    tickMs: 40,
    idleWindowMs: 0,
  });
  let bwrapProc: ReturnType<typeof spawn> | undefined;
  let d: Awaited<ReturnType<typeof startDaemon>> | undefined;
  try {
    d = await startDaemon(rig.dir, {
      platform: "linux",
      env: { HOME: labHome },
    });
    const client = await d.client();
    const spawned = await client.request<SpawnResult>("spawn", { name: "bwrap-lock", agent: "codex", cwd: root });
    const beeId = spawned.beeId;
    await waitFor(async () => {
      const v = await client.request<ViewResult>("view", { beeId });
      return v.runtime?.state === "idle" && v.bee?.providerSessionId ? v : null;
    }, "gen1 idle", 15_000);
    await client.request("stop", { beeId });
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId })).runtime?.state === "stopped", "gen1 stopped", 15_000);

    const lockPath = join(codexHome, "thread-writer-locks", "thread-lab-apy170.lock");
    bwrapProc = spawn("bwrap", [
      "--ro-bind", "/", "/",
      "--bind", root, root,
      "--dev", "/dev",
      "--proc", "/proc",
      "--die-with-parent",
      "--",
      process.execPath,
      "-e",
      `
        const fs = require("node:fs");
        const lockPath = process.argv[1];
        fs.writeFileSync(lockPath, String(process.pid));
        const fd = fs.openSync(lockPath, "r+");
        process.on("SIGTERM", () => { try { fs.unlinkSync(lockPath); } catch {} process.exit(0); });
        setInterval(() => { void fd; }, 1000);
      `,
      lockPath,
    ], { detached: true, stdio: "ignore" });
    await waitFor(() => existsSync(lockPath) && Number(readFileSync(lockPath, "utf8").trim()) > 0, "bwrap child lock", 5_000);
    const childPid = Number(readFileSync(lockPath, "utf8").trim());
    assert.notEqual(childPid, bwrapProc.pid);
    const bwrapObs = inspectProcess(bwrapProc.pid!);
    assert.equal(bwrapObs.kind, "present");
    if (bwrapObs.kind !== "present") throw new Error("bwrap not inspectable");

    const statusPath = join(rig.dir, "runners", `${beeId}.1.status.json`);
    const configPath = join(rig.dir, "runners", `${beeId}.1.json`);
    const originalStatus = readFileSync(statusPath, "utf8");
    writeFileSync(configPath, JSON.stringify({ beeId, generation: 1, statusPath }));
    writeFileSync(statusPath, originalStatus);

    await client.request("send", { beeId, body: "wake against bwrap child lock", urgency: "next" });
    await waitFor(() => existsSync(join(rig.dir, "runners", `${beeId}.2.status.json`)), "gen2 launched", 10_000, 10);
    writeFileSync(statusPath, JSON.stringify({
      hostPid: bwrapProc.pid,
      hostBirth: bwrapObs.birth,
      hostBootId: bwrapObs.bootId,
      agentPid: bwrapProc.pid,
      agentBirth: bwrapObs.birth,
      agentBootId: bwrapObs.bootId,
      beeId,
      generation: 1,
      at: Date.now(),
    }));

    const recovered = await waitFor(async () => {
      const v = await client.request<ViewResult>("view", { beeId });
      return (v.runtime?.generation ?? 0) >= 3 && v.runtime?.state === "idle" && v.view.flags.length === 0 ? v : null;
    }, "recovered after ending bwrap runner", 20_000, 40);
    assert.ok((recovered.runtime?.generation ?? 0) >= 3);
    const logText = readFileSync(join(rig.dir, "hived.log"), "utf8");
    assert.ok(logText.includes("thread_writer_locked.ended_own_runner"));
    const bwrapAfter = inspectProcess(bwrapProc.pid!);
    assert.ok(bwrapAfter.kind === "gone" || (bwrapAfter.kind === "present" && bwrapAfter.state === "zombie"));
    client.close();
  } finally {
    killPid(bwrapProc?.pid);
    if (d) await d.stop().catch(() => {});
    rig.cleanup();
    rmSync(root, { recursive: true, force: true });
  }
});
