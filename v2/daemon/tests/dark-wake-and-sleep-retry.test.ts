import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HiveDaemon, loadNodeConfig, type HostPowerReading } from "../src/index.ts";
import { HOST_CAP_CPU, HOST_CAP_GRAPHICS, DARK_WAKE_HOLD_CODE, DARK_WAKE_HOLD_MESSAGE, SLEEP_INTERRUPTED_MESSAGE } from "../src/hostPower.ts";
import { RpcClient } from "../../cli/src/client.ts";
import type { CoreStore } from "../../core/src/store.ts";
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

  await client.request<SendRpcResult>("send", {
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
    const v = await client.request<ViewResult>("view", { beeId: stopTarget.beeId });
    return v.runtime?.state === "idle" && v.view.darkWakeHold === undefined;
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
  await sleep(150);
  assert.equal((await client.request<ViewResult>("view", { beeId: bee.beeId })).runtime?.generation, 1);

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
