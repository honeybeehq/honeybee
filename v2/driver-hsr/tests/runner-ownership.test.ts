import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { claudeAdapter, stubAdapter } from "../../adapters/src/index.ts";
import { openCoreStore } from "../../core/src/index.ts";
import { RuntimeHost } from "../src/driver.ts";
import { inspectProcess, sameProcess } from "../src/psutil.ts";
import { inspectRunnerStatusFile, signalVerifiedRunner } from "../src/runner-ownership.ts";
import { AGENT_PATH, drainUntil, ofKind, sleep } from "./helpers.ts";

async function waitForFile(path: string, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!existsSync(path)) {
    if (Date.now() > deadline) throw new Error(`timeout waiting for ${path}`);
    await sleep(15);
  }
}

async function waitForGone(pid: number, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const v = inspectProcess(pid);
    if (v.kind === "gone" || (v.kind === "present" && v.state === "zombie")) return;
    await sleep(20);
  }
  throw new Error(`process ${pid} did not exit`);
}

function spawnSleeper() {
  return spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    detached: true,
    stdio: "ignore",
  });
}

function killPid(pid: number | undefined): void {
  if (!pid || pid <= 0) return;
  try { process.kill(-pid, "SIGKILL"); } catch {}
  try { process.kill(pid, "SIGKILL"); } catch {}
}

test("runner-host records exact hostBirth, hostBootId, agentBirth, and agentBootId in status.json", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-own-birth-"));
  const host = new RuntimeHost({
    sessionLogDir: join(dir, "logs"),
    resolve: () => ({ adapter: stubAdapter, command: process.execPath, args: [AGENT_PATH], cwd: dir, env: { STUB_TURN_MS: "5" } }),
  });
  try {
    host.start("bee-birth", 1);
    await drainUntil(host, (events) => ofKind(events, "booted").length > 0);
    const statusPath = join(dir, "runners", "bee-birth.1.status.json");
    const status = JSON.parse(readFileSync(statusPath, "utf8"));
    const hostObs = inspectProcess(status.hostPid);
    const agentObs = inspectProcess(status.agentPid);
    assert.equal(hostObs.kind, "present");
    assert.equal(agentObs.kind, "present");
    assert.equal(status.hostBirth, hostObs.birth);
    assert.equal(status.hostBootId, hostObs.bootId);
    assert.equal(status.agentBirth, agentObs.birth);
    assert.equal(status.agentBootId, agentObs.bootId);
    const check = inspectRunnerStatusFile(join(dir, "runners"), "bee-birth", 1, { maxGenerationExclusive: 2 });
    assert.equal(check.kind, "live");
    if (check.kind === "live") {
      assert.equal(check.target.beeId, "bee-birth");
      assert.equal(check.target.generation, 1);
      assert.equal(check.target.host?.pid, status.hostPid);
      assert.equal(check.target.agent?.pid, status.agentPid);
    }
  } finally {
    await host.disposeAllAndWait();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("onRuntimeLaunched fires immediately after async prepare() launches runner-host", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-own-async-launch-"));
  const launched: Array<{ beeId: string; generation: number; pid: number; hasIdentity: boolean }> = [];
  let finishPrepare: (() => void) | null = null;
  const host = new RuntimeHost({
    sessionLogDir: join(dir, "logs"),
    resolve: () => ({ adapter: stubAdapter, command: process.execPath, args: [AGENT_PATH], cwd: dir, env: { STUB_TURN_MS: "5" } }),
    prepare: (_beeId, _gen, _exec, done) => {
      finishPrepare = () => done();
      return { cancel: () => undefined };
    },
    onRuntimeLaunched: (beeId, generation, proc) => {
      launched.push({ beeId, generation, pid: proc.pid, hasIdentity: proc.processIdentity !== undefined });
    },
  });
  try {
    host.start("bee-prep", 2);
    assert.equal(host.procOf("bee-prep", 2), null);
    assert.equal(launched.length, 0);
    finishPrepare!();
    assert.equal(launched.length, 1);
    assert.equal(launched[0]!.beeId, "bee-prep");
    assert.equal(launched[0]!.generation, 2);
    assert.ok(launched[0]!.pid > 0);
    assert.equal(launched[0]!.hasIdentity, true);
  } finally {
    await host.disposeAllAndWait();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("starting generation 2 ends a proven live generation 1 runner before launching generation 2", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-own-prior-end-"));
  const events: Array<{ kind: string; generation: number; currentGeneration: number }> = [];
  const makeHost = () => new RuntimeHost({
    sessionLogDir: join(dir, "logs"),
    stopKillGraceMs: 500,
    resolve: () => ({ adapter: stubAdapter, command: process.execPath, args: [AGENT_PATH], cwd: dir, env: { STUB_TURN_MS: "5" } }),
    onPriorRunnerEvent: (ev) => events.push({ kind: ev.kind, generation: ev.generation, currentGeneration: ev.currentGeneration }),
  });
  const first = makeHost();
  let second: RuntimeHost | undefined;
  let gen1HostPid = 0;
  let gen1AgentPid = 0;
  try {
    first.start("bee-stub", 1);
    await drainUntil(first, (obs) => ofKind(obs, "booted").length > 0);
    const status = JSON.parse(readFileSync(join(dir, "runners", "bee-stub.1.status.json"), "utf8"));
    gen1HostPid = status.hostPid;
    gen1AgentPid = status.agentPid;
    first.detachAll();

    second = makeHost();
    second.start("bee-stub", 2);
    await drainUntil(second, (obs) => ofKind(obs, "booted").length > 0, 8000);
    assert.deepEqual(events, [{ kind: "ended", generation: 1, currentGeneration: 2 }]);
    await waitForGone(gen1HostPid);
    await waitForGone(gen1AgentPid);
    const gen2 = second.procOf("bee-stub", 2)!;
    assert.ok(gen2.pid > 0 && gen2.pid !== gen1HostPid);
    const gen2Obs = inspectProcess(gen2.pid);
    assert.equal(gen2Obs.kind, "present");
  } finally {
    if (second) await second.disposeAllAndWait();
    killPid(gen1HostPid);
    killPid(gen1AgentPid);
    rmSync(dir, { recursive: true, force: true });
  }
});

test("safety: reused pid, missing birth, legacy record, and unavailable inspection never signal a process", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-own-safety-"));
  const runnersDir = join(dir, "runners");
  mkdirSync(runnersDir, { recursive: true });
  const bystander = spawnSleeper();
  try {
    const obs = inspectProcess(bystander.pid!);
    assert.equal(obs.kind, "present");
    if (obs.kind !== "present") throw new Error("bystander not inspectable");
    const wrongBirth = process.platform === "darwin" ? "darwin:1:0" : "linux:1";

    const cases = [
      {
        name: "reused_pid",
        status: { hostPid: bystander.pid, hostBirth: wrongBirth, hostBootId: obs.bootId, beeId: "b-reused", generation: 1, at: Date.now() },
        expected: "pid_reused",
      },
      {
        name: "missing_birth",
        status: { hostPid: bystander.pid, beeId: "b-nobirth", generation: 1, at: Date.now() },
        expected: "missing_birth",
      },
      {
        name: "legacy_record",
        status: { hostPid: bystander.pid, at: Date.now() },
        expected: "status_mismatch",
      },
      {
        name: "wrong_session",
        status: { hostPid: bystander.pid, hostBirth: obs.birth, hostBootId: obs.bootId, beeId: "other-bee", generation: 1, at: Date.now() },
        expected: "status_mismatch",
      },
      {
        name: "newer_generation",
        status: { hostPid: bystander.pid, hostBirth: obs.birth, hostBootId: obs.bootId, beeId: "b-newer", generation: 3, at: Date.now() },
        expected: "generation_not_older",
        fileGen: 3,
        maxGen: 2,
      },
    ];

    for (const item of cases) {
      const beeId = item.name === "wrong_session" ? "b-target" : item.name === "legacy_record" ? "b-legacy" : item.status.beeId!;
      const gen = item.fileGen ?? 1;
      const statusPath = join(runnersDir, `${beeId}.${gen}.status.json`);
      const configPath = join(runnersDir, `${beeId}.${gen}.json`);
      writeFileSync(configPath, JSON.stringify({ beeId, generation: gen, statusPath }));
      writeFileSync(statusPath, JSON.stringify(item.status));
      const check = inspectRunnerStatusFile(runnersDir, beeId, gen, { maxGenerationExclusive: item.maxGen ?? 2 });
      assert.equal(check.kind, "unverified", item.name);
      if (check.kind === "unverified") assert.equal(check.reason, item.expected, item.name);
    }

    const unavailStatusPath = join(runnersDir, "b-unavail.1.status.json");
    writeFileSync(join(runnersDir, "b-unavail.1.json"), JSON.stringify({ beeId: "b-unavail", generation: 1, statusPath: unavailStatusPath }));
    writeFileSync(unavailStatusPath, JSON.stringify({ hostPid: bystander.pid, hostBirth: obs.birth, hostBootId: obs.bootId, beeId: "b-unavail", generation: 1, at: Date.now() }));
    const unavail = inspectRunnerStatusFile(runnersDir, "b-unavail", 1, {
      maxGenerationExclusive: 2,
      inspect: () => ({ kind: "unavailable", reason: "native_observation_failed" }),
    });
    assert.equal(unavail.kind, "unverified");
    if (unavail.kind === "unverified") assert.equal(unavail.reason, "inspection_unavailable");

    const killed: number[] = [];
    signalVerifiedRunner(
      {
        beeId: "b-reused",
        generation: 1,
        statusPath: join(runnersDir, "b-reused.1.status.json"),
        host: { pid: bystander.pid!, birth: wrongBirth, bootId: obs.bootId },
        agent: null,
        status: { hostPid: bystander.pid!, at: Date.now() },
      },
      "SIGTERM",
      { kill: (pid) => { killed.push(pid); } },
    );
    assert.deepEqual(killed, []);
    const stillAlive = inspectProcess(bystander.pid!);
    assert.ok(stillAlive.kind === "present" && sameProcess({ pid: bystander.pid!, birth: obs.birth, bootId: obs.bootId }, stillAlive));
  } finally {
    killPid(bystander.pid);
    rmSync(dir, { recursive: true, force: true });
  }
});

test("safety: runner from another hive directory or symlinked status file is never ended", async () => {
  const dirA = mkdtempSync(join(tmpdir(), "hb-own-hive-a-"));
  const dirB = mkdtempSync(join(tmpdir(), "hb-own-hive-b-"));
  const hostA = new RuntimeHost({
    sessionLogDir: join(dirA, "logs"),
    resolve: () => ({ adapter: stubAdapter, command: process.execPath, args: [AGENT_PATH], cwd: dirA, env: { STUB_TURN_MS: "5" } }),
  });
  const unverifiedEvents: Array<{ reason?: string }> = [];
  const hostB = new RuntimeHost({
    sessionLogDir: join(dirB, "logs"),
    resolve: () => ({ adapter: stubAdapter, command: process.execPath, args: [AGENT_PATH], cwd: dirB, env: { STUB_TURN_MS: "5" } }),
    onPriorRunnerEvent: (ev) => unverifiedEvents.push({ reason: ev.reason }),
  });
  try {
    hostA.start("shared-bee", 1);
    await drainUntil(hostA, (obs) => ofKind(obs, "booted").length > 0);
    const statusA = JSON.parse(readFileSync(join(dirA, "runners", "shared-bee.1.status.json"), "utf8"));
    const obsA = inspectProcess(statusA.hostPid);
    assert.equal(obsA.kind, "present");

    writeFileSync(join(dirB, "runners", "shared-bee.1.status.json"), readFileSync(join(dirA, "runners", "shared-bee.1.status.json")));
    writeFileSync(join(dirB, "runners", "shared-bee.1.json"), readFileSync(join(dirA, "runners", "shared-bee.1.json")));
    const copiedCheck = inspectRunnerStatusFile(join(dirB, "runners"), "shared-bee", 1, { maxGenerationExclusive: 2 });
    assert.equal(copiedCheck.kind, "unverified");
    if (copiedCheck.kind === "unverified") assert.equal(copiedCheck.reason, "hive_dir_mismatch");

    symlinkSync(join(dirA, "runners", "shared-bee.1.status.json"), join(dirB, "runners", "sym-bee.1.status.json"));
    const symCheck = inspectRunnerStatusFile(join(dirB, "runners"), "sym-bee", 1, { maxGenerationExclusive: 2 });
    assert.equal(symCheck.kind, "unverified");
    if (symCheck.kind === "unverified") assert.equal(symCheck.reason, "hive_dir_mismatch");

    hostB.start("shared-bee", 2);
    await drainUntil(hostB, (obs) => ofKind(obs, "booted").length > 0, 5000);
    assert.deepEqual(unverifiedEvents, [{ reason: "hive_dir_mismatch" }]);
    const afterA = inspectProcess(statusA.hostPid);
    assert.ok(obsA.kind === "present" && sameProcess({ pid: statusA.hostPid, birth: obsA.birth, bootId: obsA.bootId }, afterA));
  } finally {
    await hostB.disposeAllAndWait();
    await hostA.disposeAllAndWait();
    rmSync(dirA, { recursive: true, force: true });
    rmSync(dirB, { recursive: true, force: true });
  }
});

test("safety: canEndPriorRunner gate protects a runner under active move or handover", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-own-protected-"));
  const skipped: Array<{ kind: string; reason?: string }> = [];
  const first = new RuntimeHost({
    sessionLogDir: join(dir, "logs"),
    resolve: () => ({ adapter: stubAdapter, command: process.execPath, args: [AGENT_PATH], cwd: dir, env: { STUB_TURN_MS: "5" } }),
  });
  let second: RuntimeHost | undefined;
  let gen1HostPid = 0;
  try {
    first.start("bee-move", 1);
    await drainUntil(first, (obs) => ofKind(obs, "booted").length > 0);
    const status = JSON.parse(readFileSync(join(dir, "runners", "bee-move.1.status.json"), "utf8"));
    gen1HostPid = status.hostPid;
    const obsBefore = inspectProcess(gen1HostPid);
    assert.equal(obsBefore.kind, "present");
    first.detachAll();

    second = new RuntimeHost({
      sessionLogDir: join(dir, "logs"),
      resolve: () => ({ adapter: stubAdapter, command: process.execPath, args: [AGENT_PATH], cwd: dir, env: { STUB_TURN_MS: "5" } }),
      canEndPriorRunner: () => ({ allowed: false, reason: "active_move" }),
      onPriorRunnerEvent: (ev) => skipped.push({ kind: ev.kind, reason: ev.reason }),
    });
    second.start("bee-move", 2);
    await drainUntil(second, (obs) => ofKind(obs, "booted").length > 0, 5000);
    assert.deepEqual(skipped, [{ kind: "skipped", reason: "active_move" }]);
    const obsAfter = inspectProcess(gen1HostPid);
    assert.ok(obsBefore.kind === "present" && sameProcess({ pid: gen1HostPid, birth: obsBefore.birth, bootId: obsBefore.bootId }, obsAfter));
  } finally {
    if (second) await second.disposeAllAndWait();
    killPid(gen1HostPid);
    rmSync(dir, { recursive: true, force: true });
  }
});

test("stranded agent whose runner-host died directly is verified by agentBirth and ended before generation 2", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-own-stranded-agent-"));
  const persistentAgent = join(dir, "persistent-agent.mjs");
  writeFileSync(persistentAgent, "process.stdout.write(JSON.stringify({ event: 'ready', sessionId: 's-1' }) + '\\n'); process.stdin.on('end', () => {}); setInterval(() => {}, 1000);\n");
  const first = new RuntimeHost({
    sessionLogDir: join(dir, "logs"),
    stopKillGraceMs: 500,
    resolve: () => ({ adapter: stubAdapter, command: process.execPath, args: [persistentAgent], cwd: dir }),
  });
  let second: RuntimeHost | undefined;
  let hostPid = 0;
  let agentPid = 0;
  try {
    first.start("bee-agent", 1);
    await drainUntil(first, (obs) => ofKind(obs, "booted").length > 0);
    const statusPath = join(dir, "runners", "bee-agent.1.status.json");
    await waitForFile(statusPath);
    const status = JSON.parse(readFileSync(statusPath, "utf8"));
    hostPid = status.hostPid;
    agentPid = status.agentPid;
    first.detachAll();
    process.kill(hostPid, "SIGKILL");
    await waitForGone(hostPid);
    await sleep(80);
    const agentAlive = inspectProcess(agentPid);
    assert.equal(agentAlive.kind, "present");

    second = new RuntimeHost({
      sessionLogDir: join(dir, "logs"),
      stopKillGraceMs: 500,
      resolve: () => ({ adapter: stubAdapter, command: process.execPath, args: [AGENT_PATH], cwd: dir, env: { STUB_TURN_MS: "5" } }),
    });
    second.start("bee-agent", 2);
    await drainUntil(second, (obs) => ofKind(obs, "booted").length > 0, 8000);
    await waitForGone(agentPid);
  } finally {
    if (second) await second.disposeAllAndWait();
    first.disposeAll();
    killPid(hostPid);
    killPid(agentPid);
    rmSync(dir, { recursive: true, force: true });
  }
});

test("adopted Claude runner with bound identity while booting becomes ready and delivers mail", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-own-claude-boot-"));
  const store = openCoreStore(join(dir, "core.sqlite3"), { ephemeral: true });
  const { bee } = store.createBee({ name: "claude-boot", agent: "claude", substrate: "hsr", cwd: dir });
  const fakeClaude = join(dir, "fake-claude.mjs");
  writeFileSync(fakeClaude, `
import { createInterface } from "node:readline";
createInterface({ input: process.stdin }).on("line", (line) => {
  const msg = JSON.parse(line);
  if (msg.type === "user") {
    process.stdout.write(JSON.stringify({ type: "system", subtype: "init", session_id: "claude-sess-1" }) + "\\n");
    process.stdout.write(JSON.stringify({ type: "result", subtype: "success", result: "ack" }) + "\\n");
  }
});
setInterval(() => {}, 1000);
`);
  const makeHost = () => new RuntimeHost({
    runtimeIdentity: store.runtimeIdentityHooks(),
    sessionLogDir: join(dir, "logs"),
    resolve: () => ({ adapter: claudeAdapter, command: process.execPath, args: [fakeClaude], cwd: dir }),
  });
  const first = makeHost();
  let second: RuntimeHost | undefined;
  try {
    first.start(bee.id, 1);
    const statusPath = join(dir, "runners", `${bee.id}.1.status.json`);
    await waitForFile(statusPath);
    const deadline = Date.now() + 5000;
    while (!JSON.parse(readFileSync(statusPath, "utf8")).agentPid && Date.now() < deadline) await sleep(15);
    const proc = first.procOf(bee.id, 1)!;
    store.recordRuntimeProc(bee.id, 1, proc);
    assert.equal(store.runtimeProcessIdentity(bee.id, 1).kind, "bound");
    first.detachAll();

    second = makeHost();
    assert.equal(second.adopt(bee.id, 1, proc.pid, proc.pidStartedAt, "booting", 0), true);
    const ready = await drainUntil(second, (events) => ofKind(events, "booted").length > 0 && ofKind(events, "turn_ended").length > 0, 5000);
    assert.equal(ofKind(ready, "booted").length, 1);
    assert.equal(second.deliver(bee.id, 1, 7, "hello claude").accepted, true);
    const finished = await drainUntil(second, (events) => ofKind(events, "turn_ended").length > 0, 5000);
    assert.equal(ofKind(finished, "turn_ended").length, 1);
    assert.ok(readFileSync(join(dir, "logs", `${bee.id}.jsonl`), "utf8").includes("hello claude"));
  } finally {
    if (second) await second.disposeAllAndWait();
    first.disposeAll();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("adopted runner with socketError stays non-degraded so mid-turn completion arrives while writes are refused", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-own-sock-err-"));
  const store = openCoreStore(join(dir, "core.sqlite3"), { ephemeral: true });
  const { bee } = store.createBee({ name: "sock-err", agent: "stub", substrate: "hsr", cwd: dir });
  const quietAgent = join(dir, "quiet-agent.mjs");
  writeFileSync(quietAgent, "process.stdout.write(JSON.stringify({ event: 'ready', sessionId: 's-sock' }) + '\\n'); setInterval(() => {}, 1000);\n");
  const makeHost = () => new RuntimeHost({
    runtimeIdentity: store.runtimeIdentityHooks(),
    sessionLogDir: join(dir, "logs"),
    resolve: () => ({ adapter: stubAdapter, command: process.execPath, args: [quietAgent], cwd: dir }),
  });
  const first = makeHost();
  let second: RuntimeHost | undefined;
  try {
    first.start(bee.id, 1);
    await drainUntil(first, (events) => ofKind(events, "booted").length > 0);
    const proc = first.procOf(bee.id, 1)!;
    store.recordRuntimeProc(bee.id, 1, proc);
    const statusPath = join(dir, "runners", `${bee.id}.1.status.json`);
    const status = JSON.parse(readFileSync(statusPath, "utf8"));
    status.socketError = "EACCES";
    writeFileSync(statusPath, JSON.stringify(status));
    const obsPath = first.observationLogPath(bee.id, 1);
    const cursor = readFileSync(obsPath).length;
    first.detachAll();

    second = makeHost();
    assert.equal(second.adopt(bee.id, 1, proc.pid, proc.pidStartedAt, "running", cursor), true);
    assert.equal(second.isDegraded(bee.id, 1), false);
    appendFileSync(obsPath, `${JSON.stringify({ event: "turn_ended", messageId: 1, ok: true })}\n`);
    const events = await drainUntil(second, (obs) => ofKind(obs, "turn_ended").length > 0, 5000);
    assert.equal(ofKind(events, "turn_ended").length, 1);
    assert.equal(second.deliver(bee.id, 1, 2, "must refuse").accepted, false);
  } finally {
    if (second) await second.disposeAllAndWait();
    first.disposeAll();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
