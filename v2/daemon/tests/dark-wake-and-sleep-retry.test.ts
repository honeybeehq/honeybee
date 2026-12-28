import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HiveDaemon, loadNodeConfig, type HostPowerReading } from "../src/index.ts";
import { DaemonCore } from "../src/loops.ts";
import {
  DARK_WAKE_HOLD_CODE,
  DARK_WAKE_HOLD_MESSAGE,
  HOST_CAP_CPU,
  HOST_CAP_GRAPHICS,
  HostPowerMonitor,
  SLEEP_INTERRUPTED_MESSAGE,
  SLEEP_RETRY_PENDING_MESSAGE,
} from "../src/hostPower.ts";
import { claudeAdapter } from "../../adapters/src/claude.ts";
import { grokAdapter } from "../../adapters/src/grok.ts";
import { kimiAdapter } from "../../adapters/src/kimi.ts";
import { museAdapter } from "../../adapters/src/muse.ts";
import type { DriverObservation, RuntimeDriver } from "../../harness/src/driver.ts";
import { RpcClient } from "../../cli/src/client.ts";
import { CoreStore } from "../../core/src/store.ts";
import type { MailboxResult, SendRpcResult, SpawnResult, ViewResult } from "../src/protocol.ts";
import { makeDaemonDir, sleep, waitFor } from "./helpers.ts";

const BASE_TMP = tmpdir();
const SLEEP_CODEX = new URL("./fixtures/sleep-codex.mjs", import.meta.url).pathname;
const SLEEP_CLAUDE = new URL("./fixtures/sleep-claude.mjs", import.meta.url).pathname;

function daemonStore(daemon: HiveDaemon): CoreStore {
  return (daemon as unknown as { store: CoreStore }).store;
}

function readJsonl<T>(path: string): T[] {
  try {
    return readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line) as T);
  } catch {
    return [];
  }
}

test("zero native hostPower calls over an idle period with nothing held", { timeout: 30_000 }, async (t) => {
  const root = mkdtempSync(join(BASE_TMP, "hb-dw-idle-"));
  let calls = 0;
  const rig = makeDaemonDir({
    tickMs: 25,
    agents: {
      codex: { command: process.execPath, args: [SLEEP_CODEX], adapter: "codex" },
    },
  });
  const daemon = new HiveDaemon(loadNodeConfig(rig.dir), {
    keychainReader: async () => null,
    hostPowerPlatform: "darwin",
    readHostPower: () => {
      calls += 1;
      return { capabilities: HOST_CAP_CPU | HOST_CAP_GRAPHICS | 0x0c, onBattery: false, asleepMs: 0 };
    },
  });
  let client: RpcClient | undefined;
  t.after(async () => {
    client?.close();
    await daemon.shutdown({ preserveRuntimes: false });
    rig.cleanup();
    rmSync(root, { recursive: true, force: true });
    process.env.TMPDIR = BASE_TMP;
  });
  await daemon.start();
  client = await RpcClient.connect(daemon.cfg.socketPath, 5_000);

  const bee = await client.request<SpawnResult>("spawn", { name: "idle-bee", agent: "codex", cwd: root });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).runtime?.state === "idle", "codex idle", 15_000);

  const before = calls;
  await sleep(250);
  assert.equal(calls, before);
});

test("3 days of dark wakes holds automated starts, collapses only same-schedule same-body firings, preserves events/different bodies, bypasses human mail, and cleans meta", { timeout: 45_000 }, async (t) => {
  const root = mkdtempSync(join(BASE_TMP, "hb-dw-3days-"));
  const rpcLog = join(root, "codex.jsonl");
  let fakeNow = Date.parse("2026-12-25T22:00:00.000Z");
  let reading: HostPowerReading = { capabilities: HOST_CAP_CPU | 0x08, onBattery: true, asleepMs: 1_000 };
  const rig = makeDaemonDir({
    tickMs: 25,
    agents: {
      codex: { command: process.execPath, args: [SLEEP_CODEX], adapter: "codex", env: { SLEEP_CODEX_LOG: rpcLog } },
    },
  });
  const daemon = new HiveDaemon(loadNodeConfig(rig.dir), {
    keychainReader: async () => null,
    hostPowerPlatform: "darwin",
    clock: () => fakeNow,
    darkWakeRecheckMs: 50,
    readHostPower: () => ({ ...reading }),
  });
  let client: RpcClient | undefined;
  t.after(async () => {
    client?.close();
    await daemon.shutdown({ preserveRuntimes: false });
    rig.cleanup();
    rmSync(root, { recursive: true, force: true });
    process.env.TMPDIR = BASE_TMP;
  });
  await daemon.start();
  client = await RpcClient.connect(daemon.cfg.socketPath, 5_000);

  const bee = await client.request<SpawnResult>("spawn", { name: "sched-bee", agent: "codex", cwd: root });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).runtime?.state === "idle", "bee idle", 15_000);

  const peer = await client.request<SpawnResult>("spawn", { name: "peer-bee", agent: "codex", cwd: root });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: peer.beeId })).runtime?.state === "idle", "peer idle", 15_000);

  const stopTarget = await client.request<SpawnResult>("spawn", { name: "stopped-bee", agent: "codex", cwd: root });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: stopTarget.beeId })).runtime?.state === "idle", "stopped-bee idle", 15_000);
  await client.request("stop", { beeId: stopTarget.beeId });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: stopTarget.beeId })).runtime?.state === "stopped", "stopped-bee stopped", 10_000);

  const wakeCheck = await client.request<SendRpcResult>("send", {
    beeId: stopTarget.beeId,
    body: "wake check",
    senderKind: "automation",
    idempotencyKey: "wake:sched:2026-12-26T01:00:00.000Z:send",
  });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: stopTarget.beeId })).view.darkWakeHold, "stopped bee darkWakeHold", 5_000);
  const stoppedHeldView = await client.request<ViewResult>("view", { beeId: stopTarget.beeId });
  assert.equal(stoppedHeldView.runtime?.state, "stopped");
  assert.equal(stoppedHeldView.view.darkWakeHold?.code, DARK_WAKE_HOLD_CODE);
  assert.equal(stoppedHeldView.view.darkWakeHold?.message, DARK_WAKE_HOLD_MESSAGE);

  const schedAIds: number[] = [];
  for (let day = 1; day <= 3; day++) {
    fakeNow += 24 * 60 * 60_000;
    reading = { capabilities: HOST_CAP_CPU | 0x08, onBattery: true, asleepMs: reading.asleepMs! + 23 * 60 * 60_000 };
    const sA = await client.request<SendRpcResult>("send", {
      beeId: bee.beeId,
      body: "daily digest check",
      senderKind: "automation",
      idempotencyKey: `daily:sched:2026-12-2${5 + day}T08:00:00.000Z:send`,
    });
    schedAIds.push(sA.messageId);
  }
  const sADiff = await client.request<SendRpcResult>("send", {
    beeId: bee.beeId,
    body: "daily digest check special",
    senderKind: "automation",
    idempotencyKey: "daily:sched:2026-12-28T09:00:00.000Z:send",
  });
  const ev1 = await client.request<SendRpcResult>("send", {
    beeId: bee.beeId,
    body: "event payload one",
    senderKind: "automation",
    idempotencyKey: "gh:poll:ev1:send",
  });
  const ev2 = await client.request<SendRpcResult>("send", {
    beeId: bee.beeId,
    body: "event payload two",
    senderKind: "automation",
    idempotencyKey: "gh:poll:ev2:send",
  });
  const peerMsg = await client.request<SendRpcResult>("send", {
    beeId: bee.beeId,
    body: "hello from peer session",
    sender: peer.beeId,
  });

  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).view.darkWakeHold, "idle bee darkWakeHold", 5_000);
  await sleep(120);
  const heldBox = await client.request<MailboxResult>("mailbox", { beeId: bee.beeId });
  assert.equal(heldBox.messages.filter(m => m.deliveredAt !== null).length, 0);
  assert.ok(!heldBox.messages.some(m => m.id === schedAIds[0]));
  assert.ok(!heldBox.messages.some(m => m.id === schedAIds[1]));
  assert.ok(heldBox.messages.some(m => m.id === schedAIds[2]));
  assert.ok(heldBox.messages.some(m => m.id === sADiff.messageId));
  assert.ok(heldBox.messages.some(m => m.id === ev1.messageId));
  assert.ok(heldBox.messages.some(m => m.id === ev2.messageId));
  assert.ok(heldBox.messages.some(m => m.id === peerMsg.messageId));

  const human = await client.request<SendRpcResult>("send", {
    beeId: bee.beeId,
    body: "human urgent note",
    sender: "operator",
  });
  await waitFor(async () => {
    const box = await client.request<MailboxResult>("mailbox", { beeId: bee.beeId });
    return box.messages.find(m => m.id === human.messageId)?.deliveredAt != null;
  }, "human mail bypasses dark wake", 10_000);
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).runtime?.state === "idle", "human turn completes", 10_000);

  reading = { capabilities: HOST_CAP_CPU | HOST_CAP_GRAPHICS | 0x0c, onBattery: true, asleepMs: reading.asleepMs };
  fakeNow += 100;

  await waitFor(async () => {
    const box = await client.request<MailboxResult>("mailbox", { beeId: bee.beeId });
    const ids = [schedAIds[2]!, sADiff.messageId, ev1.messageId, ev2.messageId, peerMsg.messageId];
    return ids.every(id => box.messages.find(m => m.id === id)?.deliveredAt != null);
  }, "all kept messages delivered after full wake", 15_000);

  await waitFor(async () => {
    const box = await client.request<MailboxResult>("mailbox", { beeId: stopTarget.beeId });
    const v = await client.request<ViewResult>("view", { beeId: stopTarget.beeId });
    return box.messages.find(m => m.id === wakeCheck.messageId)?.deliveredAt != null && v.runtime?.state === "idle" && v.view.darkWakeHold === undefined;
  }, "stopped bee wakes and runs after full wake", 15_000);

  assert.equal((await client.request<ViewResult>("view", { beeId: bee.beeId })).view.darkWakeHold, undefined);
  assert.deepEqual(daemonStore(daemon).listDarkWakeAndSleepMetaKeys(), []);
});

test("mail into an already-running turn is not held during dark wake", { timeout: 30_000 }, async (t) => {
  const root = mkdtempSync(join(BASE_TMP, "hb-dw-midturn-"));
  const doneTrigger = join(root, "done");
  let reading: HostPowerReading = { capabilities: HOST_CAP_CPU | HOST_CAP_GRAPHICS | 0x0c, onBattery: false, asleepMs: 0 };
  const rig = makeDaemonDir({
    tickMs: 25,
    agents: {
      codex: { command: process.execPath, args: [SLEEP_CODEX], adapter: "codex", env: { SLEEP_CODEX_DONE_TRIGGER: doneTrigger } },
    },
  });
  const daemon = new HiveDaemon(loadNodeConfig(rig.dir), {
    keychainReader: async () => null,
    hostPowerPlatform: "darwin",
    readHostPower: () => ({ ...reading }),
  });
  let client: RpcClient | undefined;
  t.after(async () => {
    writeFileSync(doneTrigger, "1");
    client?.close();
    await daemon.shutdown({ preserveRuntimes: false });
    rig.cleanup();
    rmSync(root, { recursive: true, force: true });
    process.env.TMPDIR = BASE_TMP;
  });
  await daemon.start();
  client = await RpcClient.connect(daemon.cfg.socketPath, 5_000);

  const bee = await client.request<SpawnResult>("spawn", { name: "running-bee", agent: "codex", cwd: root });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).runtime?.state === "idle", "bee idle", 15_000);

  await client.request<SendRpcResult>("send", { beeId: bee.beeId, body: "@hold-turn" });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).runtime?.state === "running", "turn running", 10_000);

  reading = { capabilities: HOST_CAP_CPU | 0x08, onBattery: true, asleepMs: 0 };
  const midTurnAuto = await client.request<SendRpcResult>("send", {
    beeId: bee.beeId,
    body: "mid-turn automated follow-up",
    senderKind: "automation",
  });

  await waitFor(async () => {
    const box = await client.request<MailboxResult>("mailbox", { beeId: bee.beeId });
    return box.messages.find(m => m.id === midTurnAuto.messageId)?.deliveredAt != null;
  }, "mid-turn mail delivered despite dark wake", 10_000);
  writeFileSync(doneTrigger, "1");
});

test("stuck hold releases after 10 minutes with unchanging asleepMs and logs it", { timeout: 30_000 }, async (t) => {
  const root = mkdtempSync(join(BASE_TMP, "hb-dw-stuck-"));
  let fakeNow = Date.parse("2026-12-28T10:00:00.000Z");
  const reading: HostPowerReading = { capabilities: HOST_CAP_CPU | 0x08, onBattery: true, asleepMs: 4_000 };
  const rig = makeDaemonDir({
    tickMs: 25,
    agents: {
      codex: { command: process.execPath, args: [SLEEP_CODEX], adapter: "codex" },
    },
  });
  const daemon = new HiveDaemon(loadNodeConfig(rig.dir), {
    keychainReader: async () => null,
    hostPowerPlatform: "darwin",
    clock: () => fakeNow,
    darkWakeRecheckMs: 50,
    darkWakeStuckReleaseMs: 10 * 60_000,
    readHostPower: () => ({ ...reading }),
  });
  let client: RpcClient | undefined;
  t.after(async () => {
    client?.close();
    await daemon.shutdown({ preserveRuntimes: false });
    rig.cleanup();
    rmSync(root, { recursive: true, force: true });
    process.env.TMPDIR = BASE_TMP;
  });
  await daemon.start();
  client = await RpcClient.connect(daemon.cfg.socketPath, 5_000);

  const bee = await client.request<SpawnResult>("spawn", { name: "stuck-bee", agent: "codex", cwd: root });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).runtime?.state === "idle", "bee idle", 15_000);

  const msg = await client.request<SendRpcResult>("send", {
    beeId: bee.beeId,
    body: "waiting on stuck hold",
    senderKind: "automation",
  });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).view.darkWakeHold, "held initially", 5_000);

  fakeNow += 10 * 60_000 + 100;
  await waitFor(async () => {
    const box = await client.request<MailboxResult>("mailbox", { beeId: bee.beeId });
    return box.messages.find(m => m.id === msg.messageId)?.deliveredAt != null;
  }, "stuck hold releases and delivers", 10_000);
  assert.equal((await client.request<ViewResult>("view", { beeId: bee.beeId })).view.darkWakeHold, undefined);
  const logEntries = readJsonl<{ op: string }>(daemon.cfg.logPath);
  assert.ok(logEntries.some(e => e.op.includes("host_power.dark_wake.stuck_release")));
});

test("codex sleep-interrupted turn with no output retries once after full wake and does not retry a second failure", { timeout: 45_000 }, async (t) => {
  const root = mkdtempSync(join(BASE_TMP, "hb-sleep-retry-"));
  const rpcLog = join(root, "rpc.jsonl");
  const failTrigger = join(root, "fail-1");
  const fail2Trigger = join(root, "fail-2");
  const failOnceMarker = join(root, "fail-once");
  writeFileSync(failOnceMarker, "1");
  let fakeNow = Date.parse("2026-12-28T08:46:33.000Z");
  let reading: HostPowerReading = { capabilities: HOST_CAP_CPU | HOST_CAP_GRAPHICS | 0x0c, onBattery: true, asleepMs: 10_000 };
  const rig = makeDaemonDir({
    tickMs: 25,
    agents: {
      codex: {
        command: process.execPath,
        args: [SLEEP_CODEX],
        adapter: "codex",
        env: {
          SLEEP_CODEX_LOG: rpcLog,
          SLEEP_CODEX_FAIL_TRIGGER: failTrigger,
          SLEEP_CODEX_FAIL2_TRIGGER: fail2Trigger,
          SLEEP_CODEX_FAIL_ONCE_MARKER: failOnceMarker,
        },
      },
    },
  });
  const daemon = new HiveDaemon(loadNodeConfig(rig.dir), {
    keychainReader: async () => null,
    hostPowerPlatform: "darwin",
    clock: () => fakeNow,
    darkWakeRecheckMs: 50,
    readHostPower: () => ({ ...reading }),
  });
  let client: RpcClient | undefined;
  t.after(async () => {
    client?.close();
    await daemon.shutdown({ preserveRuntimes: false });
    rig.cleanup();
    rmSync(root, { recursive: true, force: true });
    process.env.TMPDIR = BASE_TMP;
  });
  await daemon.start();
  client = await RpcClient.connect(daemon.cfg.socketPath, 5_000);

  const bee = await client.request<SpawnResult>("spawn", { name: "retry-bee", agent: "codex", cwd: root });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).runtime?.state === "idle", "bee idle", 15_000);

  await client.request<SendRpcResult>("send", { beeId: bee.beeId, body: "@sleep-fail-nowork", senderKind: "automation" });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).runtime?.state === "running", "turn started", 10_000);

  reading = { capabilities: HOST_CAP_CPU | 0x08, onBattery: true, asleepMs: 900_000 };
  rmSync(failOnceMarker, { force: true });
  writeFileSync(failTrigger, "1");

  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).runtime?.state === "stopped", "broken gen stops", 10_000);
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).view.darkWakeHold !== undefined, "pending retry darkWakeHold", 5_000);
  const pendingView = await client.request<ViewResult>("view", { beeId: bee.beeId });
  assert.equal(pendingView.runtime?.generation, 1);
  assert.equal(pendingView.view.waitingForYou, false);
  assert.equal(pendingView.view.turnStop?.reason, "sleep_interrupted");
  assert.equal(pendingView.view.turnStop?.stopReason, "sleep_retry_pending");
  assert.equal(pendingView.view.turnStop?.detail, SLEEP_RETRY_PENDING_MESSAGE);
  assert.equal(pendingView.view.darkWakeHold?.code, DARK_WAKE_HOLD_CODE);
  assert.equal(pendingView.view.darkWakeHold?.message, DARK_WAKE_HOLD_MESSAGE);

  reading = { capabilities: HOST_CAP_CPU | HOST_CAP_GRAPHICS | 0x0c, onBattery: true, asleepMs: 900_000 };
  fakeNow += 100;

  await waitFor(async () => {
    const v = await client.request<ViewResult>("view", { beeId: bee.beeId });
    return v.runtime?.generation === 2 && v.runtime.state === "idle" && v.view.turnStop === undefined;
  }, "retries once on gen 2 after full wake and succeeds", 20_000);

  const calls = readJsonl<{ method: string }>(rpcLog);
  assert.ok(calls.some(c => c.method === "thread/resume"));
  assert.deepEqual(daemonStore(daemon).listDarkWakeAndSleepMetaKeys(bee.beeId), []);

  const bee2 = await client.request<SpawnResult>("spawn", { name: "retry-cap-bee", agent: "codex", cwd: root });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee2.beeId })).runtime?.state === "idle", "bee2 idle", 15_000);
  rmSync(failTrigger, { force: true });
  rmSync(fail2Trigger, { force: true });

  await client.request<SendRpcResult>("send", { beeId: bee2.beeId, body: "@sleep-fail-always" });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee2.beeId })).runtime?.state === "running", "bee2 gen1 running", 10_000);
  reading = { capabilities: HOST_CAP_CPU | HOST_CAP_GRAPHICS | 0x0c, onBattery: true, asleepMs: 1_200_000 };
  writeFileSync(failTrigger, "1");

  await waitFor(async () => {
    const v = await client.request<ViewResult>("view", { beeId: bee2.beeId });
    const box = await client.request<MailboxResult>("mailbox", { beeId: bee2.beeId });
    return v.runtime?.generation === 2 && v.runtime.state === "running" && box.messages.some(m => m.deliveredGeneration === 2);
  }, "bee2 gen2 retry starts", 20_000);

  reading = { capabilities: HOST_CAP_CPU | HOST_CAP_GRAPHICS | 0x0c, onBattery: true, asleepMs: 1_500_000 };
  writeFileSync(fail2Trigger, "1");

  const finalView = await waitFor(async () => {
    const v = await client.request<ViewResult>("view", { beeId: bee2.beeId });
    return v.runtime?.generation === 2 && v.runtime.state === "stopped" && v.view.turnStop?.reason === "sleep_interrupted" ? v : null;
  }, "bee2 stops after 2nd failure without 2nd retry", 15_000);

  await sleep(150);
  assert.equal((await client.request<ViewResult>("view", { beeId: bee2.beeId })).runtime?.generation, 2);
  assert.equal(finalView.view.turnStop?.reason, "sleep_interrupted");
  assert.equal(finalView.view.turnStop?.stopReason, "sleep");
  assert.equal(finalView.view.waitingForYou, true);
  assert.match(finalView.view.turnStop?.detail ?? "", new RegExp(SLEEP_INTERRUPTED_MESSAGE));
  assert.deepEqual(daemonStore(daemon).listDarkWakeAndSleepMetaKeys(bee2.beeId), []);
});

test("codex failure after tool call does not retry; sleep earlier then activity then provider error is not called sleep; claude connection loss shows stopped by sleep without retry", { timeout: 45_000 }, async (t) => {
  const root = mkdtempSync(join(BASE_TMP, "hb-sleep-noretry-"));
  const actTrigger = join(root, "act");
  const failTrigger = join(root, "fail");
  const claudeFailTrigger = join(root, "claude-fail");
  let reading: HostPowerReading = { capabilities: HOST_CAP_CPU | HOST_CAP_GRAPHICS | 0x0c, onBattery: true, asleepMs: 1_000 };
  const rig = makeDaemonDir({
    tickMs: 25,
    agents: {
      codex: {
        command: process.execPath,
        args: [SLEEP_CODEX],
        adapter: "codex",
        env: { SLEEP_CODEX_ACT_TRIGGER: actTrigger, SLEEP_CODEX_FAIL_TRIGGER: failTrigger },
      },
      claude: {
        command: process.execPath,
        args: [SLEEP_CLAUDE],
        adapter: "claude",
        env: { SLEEP_CLAUDE_FAIL_TRIGGER: claudeFailTrigger },
      },
    },
  });
  const daemon = new HiveDaemon(loadNodeConfig(rig.dir), {
    keychainReader: async () => null,
    hostPowerPlatform: "darwin",
    readHostPower: () => ({ ...reading }),
  });
  let client: RpcClient | undefined;
  t.after(async () => {
    client?.close();
    await daemon.shutdown({ preserveRuntimes: false });
    rig.cleanup();
    rmSync(root, { recursive: true, force: true });
    process.env.TMPDIR = BASE_TMP;
  });
  await daemon.start();
  client = await RpcClient.connect(daemon.cfg.socketPath, 5_000);

  const toolBee = await client.request<SpawnResult>("spawn", { name: "tool-bee", agent: "codex", cwd: root });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: toolBee.beeId })).runtime?.state === "idle", "tool-bee idle", 15_000);
  await client.request<SendRpcResult>("send", { beeId: toolBee.beeId, body: "@sleep-fail-after-tool" });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: toolBee.beeId })).runtime?.state === "running", "tool-bee running", 10_000);
  await sleep(100);
  reading = { capabilities: HOST_CAP_CPU | HOST_CAP_GRAPHICS | 0x0c, onBattery: true, asleepMs: 50_000 };
  writeFileSync(failTrigger, "1");

  const toolStopped = await waitFor(async () => {
    const v = await client.request<ViewResult>("view", { beeId: toolBee.beeId });
    return v.runtime?.state === "stopped" && v.view.turnStop ? v : null;
  }, "tool-bee stopped", 10_000);
  await sleep(150);
  assert.equal((await client.request<ViewResult>("view", { beeId: toolBee.beeId })).runtime?.generation, 1);
  assert.equal(toolStopped.view.turnStop?.reason, "sleep_interrupted");
  assert.equal(toolStopped.view.waitingForYou, true);
  assert.deepEqual(daemonStore(daemon).listDarkWakeAndSleepMetaKeys(toolBee.beeId), []);

  rmSync(failTrigger, { force: true });
  const earlierBee = await client.request<SpawnResult>("spawn", { name: "earlier-bee", agent: "codex", cwd: root });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: earlierBee.beeId })).runtime?.state === "idle", "earlier-bee idle", 15_000);
  await client.request<SendRpcResult>("send", { beeId: earlierBee.beeId, body: "@sleep-earlier-then-provider-err" });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: earlierBee.beeId })).runtime?.state === "running", "earlier-bee running", 10_000);

  reading = { capabilities: HOST_CAP_CPU | HOST_CAP_GRAPHICS | 0x0c, onBattery: true, asleepMs: 120_000 };
  writeFileSync(actTrigger, "1");
  await sleep(120);
  writeFileSync(failTrigger, "1");

  const earlierStopped = await waitFor(async () => {
    const v = await client.request<ViewResult>("view", { beeId: earlierBee.beeId });
    return v.runtime?.state === "stopped" && v.view.turnStop ? v : null;
  }, "earlier-bee stopped", 10_000);
  assert.equal(earlierStopped.view.turnStop?.reason, "provider_error");
  assert.notEqual(earlierStopped.view.turnStop?.reason, "sleep_interrupted");

  const claudeBee = await client.request<SpawnResult>("spawn", { name: "claude-bee", agent: "claude", cwd: root });
  await client.request<SendRpcResult>("send", { beeId: claudeBee.beeId, body: "@claude-sleep-conn-loss" });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: claudeBee.beeId })).runtime?.state === "running", "claude running", 10_000);
  reading = { capabilities: HOST_CAP_CPU | HOST_CAP_GRAPHICS | 0x0c, onBattery: true, asleepMs: 250_000 };
  writeFileSync(claudeFailTrigger, "1");

  const claudeStopped = await waitFor(async () => {
    const v = await client.request<ViewResult>("view", { beeId: claudeBee.beeId });
    return v.runtime?.state === "idle" && v.view.turnStop?.reason === "sleep_interrupted" ? v : null;
  }, "claude sleep_interrupted", 10_000);
  assert.equal(claudeStopped.view.waitingForYou, true);
  assert.match(claudeStopped.view.turnStop?.detail ?? "", new RegExp(SLEEP_INTERRUPTED_MESSAGE));
  const claudeBox = await client.request<MailboxResult>("mailbox", { beeId: claudeBee.beeId });
  assert.equal(claudeBox.messages.length, 1);
});

test("archiving and deleting sessions cleans up dark-wake schedule keys and sleep retry markers in meta", { timeout: 30_000 }, async (t) => {
  const root = mkdtempSync(join(BASE_TMP, "hb-meta-clean-"));
  const reading: HostPowerReading = { capabilities: HOST_CAP_CPU | 0x08, onBattery: true, asleepMs: 1_000 };
  const rig = makeDaemonDir({
    tickMs: 25,
    agents: {
      codex: { command: process.execPath, args: [SLEEP_CODEX], adapter: "codex" },
    },
  });
  const daemon = new HiveDaemon(loadNodeConfig(rig.dir), {
    keychainReader: async () => null,
    hostPowerPlatform: "darwin",
    readHostPower: () => ({ ...reading }),
  });
  let client: RpcClient | undefined;
  t.after(async () => {
    client?.close();
    await daemon.shutdown({ preserveRuntimes: false });
    rig.cleanup();
    rmSync(root, { recursive: true, force: true });
    process.env.TMPDIR = BASE_TMP;
  });
  await daemon.start();
  client = await RpcClient.connect(daemon.cfg.socketPath, 5_000);

  const store = daemonStore(daemon);
  const archBee = await client.request<SpawnResult>("spawn", { name: "arch-bee", agent: "codex", cwd: root });
  const delBee = await client.request<SpawnResult>("spawn", { name: "del-bee", agent: "codex", cwd: root });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: archBee.beeId })).runtime?.state === "idle", "arch idle", 15_000);
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: delBee.beeId })).runtime?.state === "idle", "del idle", 15_000);

  const m1 = await client.request<SendRpcResult>("send", {
    beeId: archBee.beeId,
    body: "scheduled check",
    senderKind: "automation",
    idempotencyKey: "k1:sched:2026-12-28T01:00:00.000Z:send",
  });
  store.queueSleepRetry(archBee.beeId, { sourceGeneration: 1, messageIds: [m1.messageId], threadFailed: true });
  assert.equal(store.listDarkWakeAndSleepMetaKeys(archBee.beeId).length, 2);

  await client.request("archive", { beeId: archBee.beeId });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: archBee.beeId })).view.lifecycle === "archived", "archived", 10_000);
  assert.deepEqual(store.listDarkWakeAndSleepMetaKeys(archBee.beeId), []);

  const m2 = await client.request<SendRpcResult>("send", {
    beeId: delBee.beeId,
    body: "scheduled check",
    senderKind: "automation",
    idempotencyKey: "k2:sched:2026-12-28T01:00:00.000Z:send",
  });
  store.queueSleepRetry(delBee.beeId, { sourceGeneration: 1, messageIds: [m2.messageId], threadFailed: true });
  assert.equal(store.listDarkWakeAndSleepMetaKeys(delBee.beeId).length, 2);

  await client.request("delete", { beeId: delBee.beeId });
  await waitFor(async () => !(await client.request<ViewResult>("view", { beeId: delBee.beeId })).view.exists, "deleted", 10_000);
  assert.deepEqual(store.listDarkWakeAndSleepMetaKeys(delBee.beeId), []);
  assert.deepEqual(store.listDarkWakeAndSleepMetaKeys(), []);
});

test("claude, grok, kimi, and muse connection loss without sleep keeps main view on linux and awake darwin; reports sleep_interrupted only with >= 1s sleep", () => {
  const cases = [
    {
      name: "claude",
      signals: claudeAdapter.parseLine(JSON.stringify({ type: "result", subtype: "error", is_error: true, result: "API Error: Connection error (ECONNRESET)" })),
    },
    {
      name: "grok",
      signals: grokAdapter({ cwd: BASE_TMP }).parseLine(JSON.stringify({ jsonrpc: "2.0", id: 1001, error: { code: -32000, message: "stream disconnected before completion" } })),
    },
    {
      name: "kimi",
      signals: kimiAdapter({ cwd: BASE_TMP }).parseLine(JSON.stringify({ jsonrpc: "2.0", id: 1001, error: { code: -32000, message: "fetch failed: socket hang up" } })),
    },
    {
      name: "muse",
      signals: museAdapter({ cwd: BASE_TMP }).parseLine(JSON.stringify({ jsonrpc: "2.0", method: "turn/completed", params: { sessionId: "s-1", terminal: "failed", error: { message: "network error: ETIMEDOUT" } } })),
    },
  ];

  for (const c of cases) {
    const ended = c.signals.find(s => s.kind === "turn_ended");
    assert.ok(ended && ended.kind === "turn_ended", `${c.name} emits turn_ended`);
    assert.equal(ended.stop, undefined, `${c.name} never sets stop directly`);
    assert.equal(typeof ended.errorDetail, "string", `${c.name} carries errorDetail hint`);

    for (const scenario of [
      { label: "linux-no-sleep", platform: "linux" as const, sleepDeltaMs: 0, expectSleep: false },
      { label: "darwin-no-sleep", platform: "darwin" as const, sleepDeltaMs: 0, expectSleep: false },
      { label: "darwin-1ms-jitter", platform: "darwin" as const, sleepDeltaMs: 1, expectSleep: false },
      { label: "darwin-real-sleep", platform: "darwin" as const, sleepDeltaMs: 2_000, expectSleep: true },
    ]) {
      const dir = mkdtempSync(join(BASE_TMP, `hb-conn-${c.name}-${scenario.label}-`));
      try {
        const store = new CoreStore(join(dir, "hive.sqlite"));
        let asleepMs = 5_000;
        const hostPower = new HostPowerMonitor({
          platform: scenario.platform,
          ...(scenario.platform === "darwin" ? {
            read: () => ({ capabilities: HOST_CAP_CPU | HOST_CAP_GRAPHICS | 0x0c, onBattery: false, asleepMs }),
            readAsleepMs: () => asleepMs,
          } : {}),
        });
        const obsQueue: DriverObservation[] = [];
        const driver: RuntimeDriver = {
          start() {},
          stop() { return { hadProcess: false }; },
          deliver() { return { accepted: true }; },
          interrupt() { return { interrupted: false, reason: "idle" }; },
          hasProcess() { return true; },
          observe() { return obsQueue.splice(0); },
          snapshotLive() { return []; },
        };
        const core = new DaemonCore({
          store,
          driver,
          hostPower,
          now: Date.now,
          log: () => {},
          policy: { bootHangTimeoutSteps: 60_000, commandsPerStep: 8, idleWindowSteps: null, i1DeadlineSteps: null },
        });

        const beeId = `${c.name}-bee`;
        store.createBee({ id: beeId, name: beeId, agent: c.name, substrate: "hsr", cwd: dir });
        store.updateRuntimeState(beeId, 1, "running", { pid: 1001, pidStartedAt: Date.now() });
        store.updateRuntimeState(beeId, 1, "idle");
        core.step();

        obsQueue.push({ beeId, generation: 1, kind: "turn_started" });
        core.step();
        asleepMs += scenario.sleepDeltaMs;
        obsQueue.push({ beeId, generation: 1, kind: "turn_ended", errorDetail: ended.errorDetail });
        core.step();

        const view = store.view(beeId, { readCursor: Date.now() + 10_000 });
        if (scenario.expectSleep) {
          assert.equal(view.turnStop?.reason, "sleep_interrupted", `${c.name} ${scenario.label}`);
          assert.equal(view.turnStop?.stopReason, "sleep", `${c.name} ${scenario.label}`);
          assert.equal(view.waitingForYou, true, `${c.name} ${scenario.label}`);
          assert.match(view.turnStop?.detail ?? "", new RegExp(SLEEP_INTERRUPTED_MESSAGE));
        } else {
          assert.equal(view.turnStop, undefined, `${c.name} ${scenario.label} must have no turnStop`);
          store.updateRuntimeState(beeId, 1, "stopped", { exitCause: "stopped_by_system" });
          const stoppedView = store.view(beeId, { readCursor: Date.now() + 10_000 });
          assert.equal(stoppedView.turnStop, undefined, `${c.name} ${scenario.label} stopped must have no turnStop`);
          assert.equal(stoppedView.waitingForYou, false, `${c.name} ${scenario.label} stopped with read output must not need user`);
        }
        store.close();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  }
});

test("1 ms asleepMs rounding jitter on codex connection loss is not treated as sleep and does not retry", { timeout: 30_000 }, async (t) => {
  const root = mkdtempSync(join(BASE_TMP, "hb-jitter-codex-"));
  const failTrigger = join(root, "fail");
  let reading: HostPowerReading = { capabilities: HOST_CAP_CPU | HOST_CAP_GRAPHICS | 0x0c, onBattery: true, asleepMs: 10_000 };
  const rig = makeDaemonDir({
    tickMs: 25,
    agents: {
      codex: {
        command: process.execPath,
        args: [SLEEP_CODEX],
        adapter: "codex",
        env: { SLEEP_CODEX_FAIL_TRIGGER: failTrigger },
      },
    },
  });
  const daemon = new HiveDaemon(loadNodeConfig(rig.dir), {
    keychainReader: async () => null,
    hostPowerPlatform: "darwin",
    readHostPower: () => ({ ...reading }),
    readHostAsleepMs: () => reading.asleepMs,
  });
  let client: RpcClient | undefined;
  t.after(async () => {
    client?.close();
    await daemon.shutdown({ preserveRuntimes: false });
    rig.cleanup();
    rmSync(root, { recursive: true, force: true });
    process.env.TMPDIR = BASE_TMP;
  });
  await daemon.start();
  client = await RpcClient.connect(daemon.cfg.socketPath, 5_000);

  const bee = await client.request<SpawnResult>("spawn", { name: "jitter-bee", agent: "codex", cwd: root });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).runtime?.state === "idle", "bee idle", 15_000);
  await client.request<SendRpcResult>("send", { beeId: bee.beeId, body: "@sleep-fail-nowork", senderKind: "automation" });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).runtime?.state === "running", "turn running", 10_000);

  reading = { capabilities: HOST_CAP_CPU | HOST_CAP_GRAPHICS | 0x0c, onBattery: true, asleepMs: 10_001 };
  writeFileSync(failTrigger, "1");

  const stopped = await waitFor(async () => {
    const v = await client.request<ViewResult>("view", { beeId: bee.beeId });
    return v.runtime?.state === "stopped" && v.view.turnStop ? v : null;
  }, "stops with provider_error", 10_000);
  await sleep(150);
  assert.equal((await client.request<ViewResult>("view", { beeId: bee.beeId })).runtime?.generation, 1);
  assert.equal(stopped.view.turnStop?.reason, "provider_error");
  assert.deepEqual(daemonStore(daemon).listDarkWakeAndSleepMetaKeys(bee.beeId), []);
});

test("step SQL and native call cost: zero SQL when idle or on linux, zero full hostPower calls and one clock-only read per busy darwin step", () => {
  for (const platform of ["linux", "darwin"] as const) {
    const dir = mkdtempSync(join(BASE_TMP, `hb-step-cost-${platform}-`));
    try {
      const store = new CoreStore(join(dir, "hive.sqlite"));
      let fullCalls = 0;
      let clockCalls = 0;
      const hostPower = new HostPowerMonitor({
        platform,
        ...(platform === "darwin" ? {
          read: () => { fullCalls += 1; return { capabilities: HOST_CAP_CPU | HOST_CAP_GRAPHICS | 0x0c, onBattery: false, asleepMs: 5_000 }; },
          readAsleepMs: () => { clockCalls += 1; return 5_000; },
        } : {}),
      });
      const activities: Array<{ beeId: string; generation: number }> = [];
      const driver: RuntimeDriver & { observeTurnActivity: () => Array<{ beeId: string; generation: number }> } = {
        start() {},
        stop() { return { hadProcess: false }; },
        deliver() { return { accepted: true }; },
        interrupt() { return { interrupted: false, reason: "idle" }; },
        hasProcess() { return true; },
        observe() { return []; },
        observeTurnActivity() { return activities.splice(0); },
        snapshotLive() { return []; },
      };
      const core = new DaemonCore({
        store,
        driver,
        hostPower,
        now: Date.now,
        log: () => {},
        policy: { bootHangTimeoutSteps: 60_000, commandsPerStep: 8, idleWindowSteps: null, i1DeadlineSteps: null },
      });
      const beeIds: string[] = [];
      for (let i = 0; i < 5; i++) {
        const id = `bee-${i}`;
        store.createBee({ id, name: id, agent: "codex", substrate: "hsr", cwd: dir });
        store.updateRuntimeState(id, 1, "running", { pid: 1000 + i, pidStartedAt: Date.now() });
        store.updateRuntimeState(id, 1, "idle");
        beeIds.push(id);
      }
      core.step();

      let sqlCount = 0;
      const rawStore = store as unknown as { stmt: (sql: string) => Record<string, unknown> };
      const origStmt = rawStore.stmt.bind(store);
      rawStore.stmt = (sql: string) => {
        const s = origStmt(sql);
        return new Proxy(s, {
          get(target, prop) {
            if (prop === "all" || prop === "get" || prop === "run") {
              return (...args: unknown[]) => {
                sqlCount += 1;
                return (target[prop] as (...a: unknown[]) => unknown)(...args);
              };
            }
            const v = target[prop as string];
            return typeof v === "function" ? v.bind(target) : v;
          },
        });
      };

      sqlCount = 0;
      fullCalls = 0;
      clockCalls = 0;
      core.step();
      assert.equal(sqlCount, 0, `${platform} idle step executes zero SQL`);
      assert.equal(fullCalls, 0, `${platform} idle step executes zero full hostPower calls`);
      assert.equal(clockCalls, 0, `${platform} idle step executes zero clock-only calls`);

      sqlCount = 0;
      fullCalls = 0;
      clockCalls = 0;
      for (const id of beeIds) activities.push({ beeId: id, generation: 1 });
      core.step();
      assert.equal(sqlCount, 0, `${platform} busy activity step executes zero SQL`);
      assert.equal(fullCalls, 0, `${platform} busy activity step executes zero full hostPower calls`);
      assert.equal(clockCalls, platform === "darwin" ? 1 : 0, `${platform} busy activity step executes at most one clock-only call`);

      store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("dark-wake schedule keys are pruned when ackMail delivers mailbox-only mail", () => {
  const dir = mkdtempSync(join(BASE_TMP, "hb-sched-ack-"));
  try {
    const store = new CoreStore(join(dir, "hive.sqlite"));
    store.createBee({ id: "inbox-bee", name: "inbox-bee", agent: "inbox", substrate: "hsr", cwd: dir });
    const inbox1 = store.send("inbox-bee", "daily digest", { senderKind: "automation", scheduleKey: "inbox:sched:" }).message;
    const inbox2 = store.send("inbox-bee", "daily digest", { senderKind: "automation", scheduleKey: "inbox:sched:" }).message;
    assert.deepEqual(store.listDarkWakeAndSleepMetaKeys("inbox-bee"), ["dark_wake_sched:inbox-bee"]);
    store.ackMail("inbox-bee", inbox2.id);
    assert.ok(inbox1.id < inbox2.id);
    assert.deepEqual(store.listDarkWakeAndSleepMetaKeys("inbox-bee"), []);
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("dark-wake schedule key is pruned from replaced message and carried to resend_anyway replacement", () => {
  const dir = mkdtempSync(join(BASE_TMP, "hb-sched-resend-"));
  try {
    const store = new CoreStore(join(dir, "hive.sqlite"));
    store.createBee({ id: "resend-bee", name: "resend-bee", agent: "codex", substrate: "hsr", cwd: dir });
    store.updateRuntimeState("resend-bee", 1, "running", { pid: 2001, pidStartedAt: Date.now() });
    store.updateRuntimeState("resend-bee", 1, "idle");
    const origDirect = store.send("resend-bee", "direct resend", { senderKind: "automation", scheduleKey: "direct:sched:" }).message;
    store.prepareUnknownDeliveryConfirmationIntent({ beeId: "resend-bee", messageId: origDirect.id, generation: 1 });
    const resolvedDirect = store.resolveDeliveryConfirmation({
      idempotencyKey: "resend-key-0",
      beeId: "resend-bee",
      messageId: origDirect.id,
      generation: 1,
      action: "resend_anyway",
    });
    assert.ok(resolvedDirect.replacementMessageId !== null);
    store.markDelivered(resolvedDirect.replacementMessageId, 1);
    assert.deepEqual(store.listDarkWakeAndSleepMetaKeys("resend-bee"), []);

    const orig = store.send("resend-bee", "scheduled ping", { senderKind: "automation", scheduleKey: "ping:sched:" }).message;
    store.prepareUnknownDeliveryConfirmationIntent({ beeId: "resend-bee", messageId: orig.id, generation: 1 });
    const resolved = store.resolveDeliveryConfirmation({
      idempotencyKey: "resend-key-1",
      beeId: "resend-bee",
      messageId: orig.id,
      generation: 1,
      action: "resend_anyway",
    });
    assert.ok(resolved.replacementMessageId !== null);
    const newer = store.send("resend-bee", "scheduled ping", { senderKind: "automation", scheduleKey: "ping:sched:" }).message;
    const collapsed = store.collapseDarkWakeSchedule("resend-bee", "ping:sched:", newer.id, newer.body);
    assert.deepEqual(collapsed, [resolved.replacementMessageId]);
    store.markDelivered(newer.id, 1);
    assert.deepEqual(store.listDarkWakeAndSleepMetaKeys("resend-bee"), []);
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("stale dark-wake schedule keys for missing or already-delivered messages are swept at boot", () => {
  const dir = mkdtempSync(join(BASE_TMP, "hb-sched-boot-"));
  try {
    const dbPath = join(dir, "hive.sqlite");
    const store = new CoreStore(dbPath);
    store.createBee({ id: "boot-bee", name: "boot-bee", agent: "codex", substrate: "hsr", cwd: dir });
    store.updateRuntimeState("boot-bee", 1, "running", { pid: 2002, pidStartedAt: Date.now() });
    store.updateRuntimeState("boot-bee", 1, "idle");
    const delivered = store.send("boot-bee", "already delivered", { senderKind: "automation" }).message;
    store.markDelivered(delivered.id, 1);
    const pending = store.send("boot-bee", "still pending", { senderKind: "automation" }).message;
    const rawDb = (store as unknown as { db: { prepare: (sql: string) => { run: (...args: unknown[]) => void } } }).db;
    rawDb.prepare("INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run("dark_wake_sched:boot-bee", JSON.stringify({ [String(delivered.id)]: "d:sched:", "999999": "gone:sched:", [String(pending.id)]: "p:sched:" }));
    rawDb.prepare("INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run("dark_wake_sched:only-stale", JSON.stringify({ "888888": "gone:sched:" }));
    store.close();

    const reopened = new CoreStore(dbPath);
    assert.deepEqual(reopened.listDarkWakeAndSleepMetaKeys("only-stale"), []);
    assert.deepEqual(reopened.listDarkWakeAndSleepMetaKeys("boot-bee"), ["dark_wake_sched:boot-bee"]);
    reopened.markDelivered(pending.id, 1);
    assert.deepEqual(reopened.listDarkWakeAndSleepMetaKeys("boot-bee"), []);
    assert.deepEqual(reopened.listDarkWakeAndSleepMetaKeys(), []);
    reopened.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
