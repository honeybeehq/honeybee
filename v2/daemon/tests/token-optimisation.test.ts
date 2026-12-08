import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildExtractiveHandoffContext,
  openCoreStore,
  renderHandoffSeed,
} from "../../core/src/index.ts";
import { loadNodeConfig } from "../src/config.ts";
import {
  contextPolicyConfigOf,
  contextPolicyOf,
  ContextPolicyError,
  effectiveContextPolicy,
  roleUsesBuiltinPolicy,
  sameContextPolicy,
  writeContextPolicy,
} from "../src/contextPolicy.ts";
import {
  newestSegmentCompactSummary,
  readChampionMemory,
  readLastContextTokens,
  readLatestCompactSummary,
} from "../src/coldWake.ts";
import { DaemonCore, type I1ViolationEvent } from "../src/loops.ts";
import type {
  ContextPolicySetResult,
  DeployInfoResult,
  MailboxResult,
  SendRpcResult,
  SpawnResult,
  ViewResult,
} from "../src/protocol.ts";
import { FakeDriver, makeDaemonDir, startDaemon, waitFor, type DaemonHandle } from "./helpers.ts";

const here = dirname(fileURLToPath(import.meta.url));
const FAKE_CLAUDE = join(here, "..", "..", "driver-hsr", "test-agent", "fake-claude.mjs");

test("contextPolicy validates, merges, compares, and persists coldWakeHandoff and asleepMailBatchMs", () => {
  const valid = contextPolicyOf(
    {
      autoCompactWindow: 300_000,
      coldWakeHandoff: { minIdleMs: 3_600_000, minContextTokens: 200_000 },
      asleepMailBatchMs: 120_000,
    },
    "p",
  );
  assert.deepEqual(valid, {
    autoCompactWindow: 300_000,
    coldWakeHandoff: { minIdleMs: 3_600_000, minContextTokens: 200_000 },
    asleepMailBatchMs: 120_000,
  });
  assert.equal(sameContextPolicy(valid, { ...valid, coldWakeHandoff: { minIdleMs: 3_600_000, minContextTokens: 200_000 } }), true);
  assert.equal(sameContextPolicy(valid, { ...valid, asleepMailBatchMs: 60_000 }), false);
  assert.equal(sameContextPolicy(valid, { ...valid, coldWakeHandoff: { minIdleMs: 3_600_000, minContextTokens: 150_000 } }), false);

  for (const bad of [
    { coldWakeHandoff: null },
    { coldWakeHandoff: {} },
    { coldWakeHandoff: { minIdleMs: 59_999, minContextTokens: 200_000 } },
    { coldWakeHandoff: { minIdleMs: 3_600_000, minContextTokens: 9_999 } },
    { coldWakeHandoff: { minIdleMs: 3_600_000, minContextTokens: 200_000, extra: 1 } },
    { asleepMailBatchMs: 4_999 },
    { asleepMailBatchMs: 600_001 },
    { asleepMailBatchMs: 120_000.5 },
  ]) {
    assert.throws(() => contextPolicyOf(bad, "p"), ContextPolicyError, JSON.stringify(bad));
  }

  const root = mkdtempSync(join(tmpdir(), "hb-tokopt-cfg-"));
  try {
    const configPath = join(root, "config.json");
    const cfg = writeContextPolicy(configPath, { role: "champion" }, valid);
    assert.deepEqual(effectiveContextPolicy(cfg, null, "champion"), valid);
    const raw = JSON.parse(readFileSync(configPath, "utf8"));
    assert.deepEqual(raw.contextPolicy, { roles: { champion: { autoCompactWindow: 300_000 } } });
    assert.deepEqual(raw.contextPolicyLabs, { roles: { champion: { coldWakeHandoff: { minIdleMs: 3_600_000, minContextTokens: 200_000 } , asleepMailBatchMs: 120_000 } } });
    assert.deepEqual(loadNodeConfig(root).contextPolicy, cfg);
    const cleared = writeContextPolicy(configPath, { role: "champion" }, null);
    assert.equal(effectiveContextPolicy(cleared, null, "champion").coldWakeHandoff, undefined);
    assert.equal(effectiveContextPolicy(cleared, null, "champion").asleepMailBatchMs, undefined);
    const clearedRaw = JSON.parse(readFileSync(configPath, "utf8"));
    assert.equal("contextPolicy" in clearedRaw, false);
    assert.equal("contextPolicyLabs" in clearedRaw, false);

    const labsOnly = writeContextPolicy(configPath, { role: "champion" }, { asleepMailBatchMs: 60_000 });
    assert.equal(roleUsesBuiltinPolicy(labsOnly, "champion"), true);
    assert.deepEqual(effectiveContextPolicy(labsOnly, null, "champion"), { autoCompactWindow: 683_000, asleepMailBatchMs: 60_000 });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

const PRE_LABS_POLICY_KEYS = new Set(["window", "autoCompactWindow", "autoCompactPercent"]);

function preLabsStrictParse(raw: Record<string, unknown>): void {
  const block = raw.contextPolicy as Record<string, Record<string, unknown>> | undefined;
  if (block === undefined) return;
  const policies: unknown[] = [];
  if (block.default !== undefined) policies.push(block.default);
  for (const scope of ["roles", "workspaces"]) policies.push(...Object.values(block[scope] ?? {}));
  for (const policy of policies) {
    for (const key of Object.keys(policy as Record<string, unknown>)) {
      if (!PRE_LABS_POLICY_KEYS.has(key)) throw new ContextPolicyError(`config: contextPolicy.*.${key} is not a context policy field`);
    }
  }
}

test("a config written with Labs fields still boots a pre-Labs strict parser, and unknown policy keys never fail config load", () => {
  const root = mkdtempSync(join(tmpdir(), "hb-tokopt-rollback-"));
  try {
    const configPath = join(root, "config.json");
    writeContextPolicy(configPath, null, { window: "1m", coldWakeHandoff: { minIdleMs: 60_000, minContextTokens: 50_000 } });
    writeContextPolicy(configPath, { role: "champion" }, { autoCompactPercent: 80, asleepMailBatchMs: 30_000 });
    writeContextPolicy(configPath, { workspace: "w1" }, { asleepMailBatchMs: 45_000 });
    const raw = JSON.parse(readFileSync(configPath, "utf8")) as Record<string, unknown>;
    assert.doesNotThrow(() => preLabsStrictParse(raw));
    assert.deepEqual(raw.contextPolicy, { default: { window: "1m" }, roles: { champion: { autoCompactPercent: 80 } } });
    assert.deepEqual(raw.contextPolicyLabs, {
      default: { coldWakeHandoff: { minIdleMs: 60_000, minContextTokens: 50_000 } },
      roles: { champion: { asleepMailBatchMs: 30_000 } },
      workspaces: { w1: { asleepMailBatchMs: 45_000 } },
    });
    const loaded = loadNodeConfig(root);
    assert.deepEqual(effectiveContextPolicy(loaded.contextPolicy, "w1", "champion"), {
      window: "1m",
      coldWakeHandoff: { minIdleMs: 60_000, minContextTokens: 50_000 },
      autoCompactPercent: 80,
      asleepMailBatchMs: 45_000,
    });

    writeFileSync(configPath, JSON.stringify({ contextPolicy: { default: { window: "200k", futureKnob: 1 } }, contextPolicyLabs: { roles: { champion: { futureLab: true, window: "1m" } } } }));
    const lenient = loadNodeConfig(root);
    assert.deepEqual(lenient.contextPolicy.default, { window: "200k" });
    assert.deepEqual(lenient.contextPolicy.roles, { champion: {} });
    assert.deepEqual(lenient.contextPolicyWarnings, [
      "config: contextPolicy.default.futureKnob is not a context policy field this build knows; ignored",
      "config: contextPolicyLabs.roles.champion.futureLab is not a context policy field this build knows; ignored",
      "config: contextPolicyLabs.roles.champion.window is not a context policy field this build knows; ignored",
    ]);
    assert.throws(() => contextPolicyConfigOf({ contextPolicy: { default: { futureKnob: 1 } } }), ContextPolicyError);
    assert.throws(() => contextPolicyOf({ futureKnob: 1 }, "contextPolicy.set: policy"), ContextPolicyError);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("newest-segment compaction summary only: an older pre-handoff segment summary never reaches the handoff seed", () => {
  const root = mkdtempSync(join(tmpdir(), "hb-tokopt-seg-"));
  try {
    const older = join(root, "s1.jsonl");
    const newer = join(root, "s2.jsonl");
    writeFileSync(older, JSON.stringify({ type: "user", isCompactSummary: true, message: { role: "user", content: "This session is being continued from a previous conversation. STALE pre-handoff summary." } }) + "\n");
    writeFileSync(newer, JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "fresh" }], usage: { input_tokens: 10 } } }) + "\n");
    assert.equal(newestSegmentCompactSummary([{ ordinal: 1, path: older }, { ordinal: 2, path: newer }]), null);
    assert.equal(newestSegmentCompactSummary([{ ordinal: 2, path: newer }, { ordinal: 1, path: older }]), null);
    assert.equal(newestSegmentCompactSummary([{ ordinal: 1, path: older }, { ordinal: 2, path: null }]), null);
    appendFileSync(newer, JSON.stringify({ type: "user", isCompactSummary: true, message: { role: "user", content: "This session is being continued from a previous conversation. Current summary." } }) + "\n");
    assert.equal(
      newestSegmentCompactSummary([{ ordinal: 1, path: older }, { ordinal: 2, path: newer }]),
      "This session is being continued from a previous conversation. Current summary.",
    );
    assert.equal(newestSegmentCompactSummary([]), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("asleep batching classifies mail like human delivery: now and real humans wake at once, automation and pollinate are batched, non-Champions never batch", () => {
  const root = mkdtempSync(join(tmpdir(), "hb-tokopt-class-"));
  let now = 5_000_000;
  try {
    const store = openCoreStore(join(root, "hive.sqlite"), {
      now: () => now,
      asleepMailBatchMsForBee: (bee) => (bee.tags.includes("apiary:role=champion") ? 120_000 : null),
    });
    try {
      const coldStoppedBee = (name: string, tags: string[]) => {
        const { bee } = store.createBee({ name, agent: "claude", substrate: "direct", cwd: root, tags });
        store.updateRuntimeState(bee.id, 1, "running");
        store.recordOutput(bee.id);
        store.updateRuntimeState(bee.id, 1, "stopped", { exitCause: "stopped_by_system" });
        return bee;
      };
      const champion = ["apiary:role=champion"];
      const beeIds = {
        automation: coldStoppedBee("c-automation", champion).id,
        pollinate: coldStoppedBee("c-pollinate", champion).id,
        hive: coldStoppedBee("c-hive", champion).id,
        nowUrgent: coldStoppedBee("c-now", champion).id,
        human: coldStoppedBee("c-human", champion).id,
        humanKind: coldStoppedBee("c-human-kind", champion).id,
        worker: coldStoppedBee("worker", []).id,
      };
      now += 65 * 60_000;
      const batched = (id: string, opts: Parameters<typeof store.send>[2]) => {
        const sent = store.send(id, "ping", opts);
        return { reason: sent.wakeCommand?.args.reason, nextAttemptAt: sent.wakeCommand?.nextAttemptAt };
      };
      assert.deepEqual(batched(beeIds.automation, { sender: "ci-bot", senderKind: "automation" }), { reason: "asleep_mail_batch", nextAttemptAt: now + 120_000 });
      assert.deepEqual(batched(beeIds.pollinate, { sender: "human:pollinate" }), { reason: "asleep_mail_batch", nextAttemptAt: now + 120_000 });
      assert.deepEqual(batched(beeIds.hive, { sender: "hive:watchdog" }), { reason: "asleep_mail_batch", nextAttemptAt: now + 120_000 });
      assert.deepEqual(batched(beeIds.nowUrgent, { sender: "ci-bot", senderKind: "automation", urgency: "now" }), { reason: undefined, nextAttemptAt: now });
      assert.deepEqual(batched(beeIds.human, { sender: "human:alice" }), { reason: undefined, nextAttemptAt: now });
      assert.deepEqual(batched(beeIds.humanKind, { sender: "phone-relay", senderKind: "human" }), { reason: undefined, nextAttemptAt: now });
      assert.deepEqual(batched(beeIds.worker, { sender: "worker-2" }), { reason: undefined, nextAttemptAt: now });
      assert.equal(store.asleepMailBatchDueAt(beeIds.worker), null);
    } finally {
      store.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

function batchI1Rig(failWake: boolean) {
  const root = mkdtempSync(join(tmpdir(), "hb-tokopt-i1-"));
  let time = 10_000;
  const now = () => time;
  const store = openCoreStore(join(root, "core.sqlite"), {
    now,
    ephemeral: true,
    backoffBaseMs: 30 * 60_000,
    asleepMailBatchMsForBee: (bee) => (bee.tags.includes("apiary:role=champion") ? 120_000 : null),
  });
  const driver = new FakeDriver(now);
  const violations: I1ViolationEvent[] = [];
  const core = new DaemonCore({ store, driver, now, log: () => {}, onI1Violation: (v) => { violations.push(v); }, policy: { idleWindowSteps: null, commandsPerStep: 8, i1DeadlineSteps: 60_000, bootHangTimeoutSteps: 100_000 } });
  core.boot();
  const bee = store.createBee({ name: "champ", agent: "stub", substrate: "hsr", cwd: root, tags: ["apiary:role=champion"] }).bee;
  store.enqueueCommand("spawn", bee.id);
  const tick = (count: number, ms = 22): void => { for (let i = 0; i < count; i++) { time += ms; core.step(); } };
  tick(4);
  assert.equal(store.currentRuntime(bee.id)?.state, "idle");
  store.enqueueCommand("stop", bee.id, { cause: "stopped_by_user" });
  tick(10);
  assert.equal(store.currentRuntime(bee.id)?.state, "stopped");
  const failedWakes: number[] = [];
  if (failWake) {
    const claim = store.claimNextCommand.bind(store);
    store.claimNextCommand = (options) => {
      const command = claim(options);
      if (command?.verb === "send_wake" && command.args.reason === "asleep_mail_batch") {
        store.reportCommandFailure(command.id, "spawn_failed", "simulated wake failure");
        failedWakes.push(command.id);
        return null;
      }
      return command;
    };
  }
  return { store, bee, tick, violations, failedWakes, advance: (ms: number) => { time += ms; }, now, close: () => { store.close(); rmSync(root, { recursive: true, force: true }); } };
}

test("I1 measures a batched wake from its fixed batchDueAt: wake-failure backoff is reported, an on-time batch wake is not", () => {
  const failing = batchI1Rig(true);
  try {
    failing.advance(65 * 60_000);
    const sent = failing.store.send(failing.bee.id, "routine status", { sender: "worker-1" });
    const dueAt = failing.now() + 120_000;
    assert.equal(sent.wakeCommand?.args.batchDueAt, dueAt);
    failing.tick(130, 1_000);
    assert.equal(failing.failedWakes.length, 1, "the batch wake was attempted once and failed into backoff");
    const requeued = failing.store.getCommand(sent.wakeCommand!.id)!;
    assert.equal(requeued.status, "queued");
    assert.ok(requeued.nextAttemptAt >= dueAt + 30 * 60_000, "backoff moved the mutable next attempt far past the batch window");
    assert.equal(requeued.args.batchDueAt, dueAt, "batchDueAt stays fixed through backoff");
    assert.equal(failing.store.asleepMailBatchDueAt(failing.bee.id), dueAt);
    failing.tick(80, 1_000);
    const violation = failing.violations.find((v) => v.messageId === sent.message.id);
    assert.ok(violation, "I1 reports the overdue batched message despite the backed-off wake");
    assert.equal(violation!.deadline, dueAt + 60_000);
  } finally {
    failing.close();
  }

  const onTime = batchI1Rig(false);
  try {
    onTime.advance(65 * 60_000);
    const sent = onTime.store.send(onTime.bee.id, "routine status", { sender: "worker-1" });
    assert.equal(sent.wakeCommand?.args.reason, "asleep_mail_batch");
    onTime.tick(300, 1_000);
    assert.notEqual(onTime.store.getMessage(sent.message.id)?.deliveredAt ?? null, null, "the batched message is delivered after the window");
    assert.deepEqual(onTime.violations, [], "a batch wake that runs on time is not an I1 violation");
  } finally {
    onTime.close();
  }
});

test("coldWake readers extract context tokens, compact summary, and Champion MEMORY.md into handoff seed", () => {
  const root = mkdtempSync(join(tmpdir(), "hb-tokopt-cw-"));
  try {
    const logPath = join(root, "session.jsonl");
    writeFileSync(join(root, "MEMORY.md"), "# Champion Notes\nAlways verify proof links.\n");
    writeFileSync(
      logPath,
      [
        JSON.stringify({ type: "user", isCompactSummary: true, message: { role: "user", content: "This session is being continued from a previous conversation. Key decision: ship behind Labs." } }),
        JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "ok" }], usage: { input_tokens: 120, cache_read_input_tokens: 210_000, cache_creation_input_tokens: 40_000 } } }),
        JSON.stringify({ type: "assistant", isSidechain: true, message: { role: "assistant", content: [{ type: "text", text: "side" }], usage: { input_tokens: 50, cache_read_input_tokens: 5_000 } } }),
      ].join("\n") + "\n",
    );
    assert.equal(readLastContextTokens("claude", logPath), 250_120);
    assert.equal(
      readLatestCompactSummary(logPath),
      "This session is being continued from a previous conversation. Key decision: ship behind Labs.",
    );
    assert.equal(readChampionMemory(root), "# Champion Notes\nAlways verify proof links.");

    appendFileSync(
      logPath,
      JSON.stringify({ type: "system", subtype: "compact_boundary", compact_metadata: { trigger: "auto", pre_tokens: 250_120, post_tokens: 28_000 } }) + "\n",
    );
    assert.equal(readLastContextTokens("claude", logPath), 28_000);

    const ctx = buildExtractiveHandoffContext({
      bee: { id: "b1", name: "champ", title: null, cwd: root, substrate: "direct", agent: "claude", args: null, cellId: null },
      target: { agent: "claude", args: null },
      instruction: null,
      turns: [{ role: "user", text: "hello" }, { role: "assistant", text: "hi" }],
      transcriptTruncated: false,
      segments: [],
      messages: [],
      seals: [],
      tasks: [],
      questions: [],
      memory: readChampionMemory(root),
      compactSummary: readLatestCompactSummary(logPath),
      now: 1_000,
    });
    const rendered = renderHandoffSeed(ctx, { beeName: "champ", fromAgent: "claude", toAgent: "claude" });
    assert.ok(rendered.includes("## Champion memory (MEMORY.md)"));
    assert.ok(rendered.includes("Always verify proof links."));
    assert.ok(rendered.includes("## Latest compaction summary"));
    assert.ok(rendered.includes("Key decision: ship behind Labs."));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("asleepMailBatchMs holds routine asleep wakes on a fixed window, bypasses humans/urgent, guards cache expiry, and expedites on opt-out", () => {
  const root = mkdtempSync(join(tmpdir(), "hb-tokopt-batch-"));
  let now = 1_000_000;
  let batchMs: number | null = 120_000;
  try {
    const store = openCoreStore(join(root, "hive.sqlite"), {
      now: () => now,
      asleepMailBatchMsForBee: (bee) => (bee.tags.includes("apiary:role=champion") ? batchMs : null),
    });
    try {
      const { bee } = store.createBee({ name: "champ-a", agent: "claude", substrate: "direct", cwd: root, tags: ["apiary:role=champion"] });
      store.updateRuntimeState(bee.id, 1, "running");
      store.recordOutput(bee.id);
      store.updateRuntimeState(bee.id, 1, "stopped", { exitCause: "stopped_by_system" });

      // Cold after 65m: routine mail #1 delays send_wake by fixed 120s.
      now += 65 * 60_000;
      const t0 = now;
      const s1 = store.send(bee.id, "routine status 1", { sender: "worker-1", urgency: "next" });
      assert.equal(s1.wakeCommand?.verb, "send_wake");
      assert.equal(s1.wakeCommand?.nextAttemptAt, t0 + 120_000);
      assert.equal(s1.wakeCommand?.args.reason, "asleep_mail_batch");
      assert.equal(s1.wakeCommand?.args.batchDueAt, t0 + 120_000);
      assert.equal(store.asleepMailBatchDueAt(bee.id), t0 + 120_000);

      // Routine mail #2 at +40s keeps the fixed window (does NOT slide to +160s).
      now = t0 + 40_000;
      const s2 = store.send(bee.id, "routine status 2", { sender: "worker-2", urgency: "next" });
      assert.equal(s2.wakeCommand?.nextAttemptAt, t0 + 120_000);

      // Human / operator mail at +45s bypasses and expedites immediately.
      now = t0 + 45_000;
      const s3 = store.send(bee.id, "human urgent check", { sender: "operator", urgency: "next" });
      assert.equal(s3.wakeCommand?.nextAttemptAt, now);
      assert.equal(s3.wakeCommand?.args.reason, undefined);
      assert.equal(store.asleepMailBatchDueAt(bee.id), null);

      // Cache-expiry guard: stopped at 54m idle (54m + 2m >= 55m, < 60m) must NOT delay across cache expiry.
      const { bee: beeB } = store.createBee({ name: "champ-b", agent: "claude", substrate: "direct", cwd: root, tags: ["apiary:role=champion"] });
      store.updateRuntimeState(beeB.id, 1, "running");
      store.recordOutput(beeB.id);
      store.updateRuntimeState(beeB.id, 1, "stopped", { exitCause: "stopped_by_user" });
      now += 54 * 60_000;
      const nearExpiry = store.send(beeB.id, "routine near cache cliff", { sender: "worker-1", urgency: "next" });
      assert.equal(nearExpiry.wakeCommand?.nextAttemptAt, now);
      assert.equal(nearExpiry.wakeCommand?.args.reason, undefined);

      // Opt-out expedite: clearing policy immediately expedites held asleep_mail_batch wakes.
      const { bee: beeC } = store.createBee({ name: "champ-c", agent: "claude", substrate: "direct", cwd: root, tags: ["apiary:role=champion"] });
      store.updateRuntimeState(beeC.id, 1, "running");
      store.recordOutput(beeC.id);
      store.updateRuntimeState(beeC.id, 1, "stopped", { exitCause: "stopped_by_system" });
      now += 65 * 60_000;
      const held = store.send(beeC.id, "routine held", { sender: "worker-1", urgency: "next" });
      assert.equal(held.wakeCommand?.nextAttemptAt, now + 120_000);
      batchMs = null;
      now += 10_000;
      assert.equal(store.expediteAsleepMailBatches(), 1);
      const afterCmd = store.listCommands({ beeId: beeC.id }).find((c) => c.id === held.wakeCommand!.id)!;
      assert.equal(afterCmd.nextAttemptAt, now);
      assert.equal(afterCmd.args.reason, undefined);
    } finally {
      store.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("daemon RPC: capability advertised, cold-wake handoff triggers on cold oversized Champion and skips small/off", { timeout: 120_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), "hb-tokopt-rpc-"));
  const champCwd = join(root, "champ-home");
  const smallCwd = join(root, "small-home");
  const workerCwd = join(root, "worker-home");
  mkdirSync(champCwd, { recursive: true });
  mkdirSync(smallCwd, { recursive: true });
  mkdirSync(workerCwd, { recursive: true });
  writeFileSync(join(champCwd, "MEMORY.md"), "# Ops Champion\nRemember the canary gate.\n");
  const argvLog = join(root, "argv.jsonl");
  const { dir, cleanup } = makeDaemonDir({
    agents: {
      claude: {
        command: process.execPath,
        args: [FAKE_CLAUDE, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"],
        adapter: "claude",
        env: { FAKE_CLAUDE_ARGV_LOG: argvLog },
      },
    },
  });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(dir);
    const client = await daemon.client();
    const info = await client.request<DeployInfoResult>("deployInfo");
    assert.ok(info.capabilities.includes("context.policy.token_optimisation.v1"));

    const set = await client.request<ContextPolicySetResult>("contextPolicy.set", {
      role: "champion",
      policy: {
        autoCompactWindow: 300_000,
        coldWakeHandoff: { minIdleMs: 60_000, minContextTokens: 200_000 },
        asleepMailBatchMs: 120_000,
      },
    });
    assert.equal(set.applied, true);
    const setDefault = await client.request<ContextPolicySetResult>("contextPolicy.set", {
      policy: { coldWakeHandoff: { minIdleMs: 60_000, minContextTokens: 200_000 }, asleepMailBatchMs: 120_000 },
    });
    assert.equal(setDefault.applied, true);
    assert.deepEqual(set.stored, {
      autoCompactWindow: 300_000,
      coldWakeHandoff: { minIdleMs: 60_000, minContextTokens: 200_000 },
      asleepMailBatchMs: 120_000,
    });

    const champ = await client.request<SpawnResult>("spawn", {
      name: "champ-cold",
      agent: "claude",
      cwd: champCwd,
      tags: ["apiary:role=champion"],
    });
    const small = await client.request<SpawnResult>("spawn", {
      name: "champ-small",
      agent: "claude",
      cwd: smallCwd,
      tags: ["apiary:role=champion"],
    });
    const worker = await client.request<SpawnResult>("spawn", {
      name: "worker-big",
      agent: "claude",
      cwd: workerCwd,
    });
    const firstChamp = await client.request<SendRpcResult>("send", { beeId: champ.beeId, body: "initial setup" });
    const firstSmall = await client.request<SendRpcResult>("send", { beeId: small.beeId, body: "initial setup" });
    const firstWorker = await client.request<SendRpcResult>("send", { beeId: worker.beeId, body: "initial setup" });
    await waitFor(async () => {
      const m1 = await client.request<MailboxResult>("mailbox", { beeId: champ.beeId, includeDelivered: true });
      const m2 = await client.request<MailboxResult>("mailbox", { beeId: small.beeId, includeDelivered: true });
      const m3 = await client.request<MailboxResult>("mailbox", { beeId: worker.beeId, includeDelivered: true });
      return m1.messages.some((m) => m.id === firstChamp.messageId && m.deliveredAt !== null)
        && m2.messages.some((m) => m.id === firstSmall.messageId && m.deliveredAt !== null)
        && m3.messages.some((m) => m.id === firstWorker.messageId && m.deliveredAt !== null);
    }, "initial turns delivered");

    await client.request("stop", { beeId: champ.beeId });
    await client.request("stop", { beeId: small.beeId });
    await client.request("stop", { beeId: worker.beeId });
    await waitFor(async () => {
      const v1 = await client.request<ViewResult>("view", { beeId: champ.beeId });
      const v2 = await client.request<ViewResult>("view", { beeId: small.beeId });
      const v3 = await client.request<ViewResult>("view", { beeId: worker.beeId });
      return v1.runtime?.state === "stopped" && v2.runtime?.state === "stopped" && v3.runtime?.state === "stopped";
    }, "all stopped");

    // Seed both logs: champ-cold has 260k tokens + compact summary; champ-small has 40k tokens.
    const vChampBefore = await client.request<ViewResult>("view", { beeId: champ.beeId });
    const vSmallBefore = await client.request<ViewResult>("view", { beeId: small.beeId });
    const champLog = vChampBefore.bee!.sessionLogPath!;
    const smallLog = vSmallBefore.bee!.sessionLogPath!;
    appendFileSync(
      champLog,
      [
        JSON.stringify({ type: "user", isCompactSummary: true, message: { role: "user", content: "This session is being continued from a previous conversation. Prior summary: verified canary." } }),
        JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "ready" }], usage: { input_tokens: 100, cache_read_input_tokens: 240_000, cache_creation_input_tokens: 20_000 } } }),
      ].join("\n") + "\n",
    );
    const vWorkerBefore = await client.request<ViewResult>("view", { beeId: worker.beeId });
    appendFileSync(
      vWorkerBefore.bee!.sessionLogPath!,
      JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "big worker" }], usage: { input_tokens: 100, cache_read_input_tokens: 400_000 } } }) + "\n",
    );
    appendFileSync(
      smallLog,
      JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "small" }], usage: { input_tokens: 100, cache_read_input_tokens: 40_000 } } }) + "\n",
    );

    // Backdate last_output_at by 90m in SQLite to simulate a 90m cold idle stop.
    await daemon.stop();
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(join(dir, "core.sqlite3"));
    const ninetyMinAgo = Date.now() - 90 * 60_000;
    db.prepare("UPDATE bees SET last_output_at = ? WHERE id IN (?, ?, ?)").run(ninetyMinAgo, champ.beeId, small.beeId, worker.beeId);
    db.close();

    daemon = await startDaemon(dir);
    const client2 = await daemon.client();

    // Send an operator message (bypasses asleep-mail batch delay) to both Champions.
    const wakeChamp = await client2.request<SendRpcResult>("send", { beeId: champ.beeId, body: "check canary now", sender: "operator" });
    const wakeSmall = await client2.request<SendRpcResult>("send", { beeId: small.beeId, body: "check small now", sender: "operator" });
    const wakeWorker = await client2.request<SendRpcResult>("send", { beeId: worker.beeId, body: "routine worker ping", sender: champ.beeId });

    await waitFor(async () => {
      const m1 = await client2.request<MailboxResult>("mailbox", { beeId: champ.beeId, includeDelivered: true });
      const m2 = await client2.request<MailboxResult>("mailbox", { beeId: small.beeId, includeDelivered: true });
      return m1.messages.some((m) => m.id === wakeChamp.messageId && m.deliveredAt !== null)
        && m2.messages.some((m) => m.id === wakeSmall.messageId && m.deliveredAt !== null);
    }, "wakes delivered", 20_000);
    await waitFor(async () => {
      const m = await client2.request<MailboxResult>("mailbox", { beeId: worker.beeId, includeDelivered: true });
      return m.messages.some((row) => row.id === wakeWorker.messageId && row.deliveredAt !== null);
    }, "worker woke and received its mail", 20_000);
    const mWorker = await client2.request<MailboxResult>("mailbox", { beeId: worker.beeId, includeDelivered: true });
    assert.equal(mWorker.messages.some((m) => m.sender === "hive:handoff"), false, "a non-Champion must never take a cold-wake handoff");
    assert.equal((await client2.request<ViewResult>("view", { beeId: worker.beeId })).handoff ?? null, null);

    const mChamp = await client2.request<MailboxResult>("mailbox", { beeId: champ.beeId, includeDelivered: true });
    const mSmall = await client2.request<MailboxResult>("mailbox", { beeId: small.beeId, includeDelivered: true });
    const seedMsg = mChamp.messages.find((m) => m.sender === "hive:handoff");
    assert.ok(seedMsg, "oversized cold Champion should have received a hive:handoff seed message");
    assert.ok(seedMsg!.deliveredAt !== null, "handoff seed should be delivered");
    assert.ok(seedMsg!.body.includes("Remember the canary gate."), "seed should include Champion MEMORY.md");
    assert.ok(seedMsg!.body.includes("Prior summary: verified canary."), "seed should include latest compact summary");
    assert.equal(mSmall.messages.some((m) => m.sender === "hive:handoff"), false, "small Champion below minContextTokens must NOT handoff");

    const vChamp = await client2.request<ViewResult>("view", { beeId: champ.beeId });
    assert.equal(vChamp.handoff?.phase, "complete");
    const rawConfig = JSON.parse(readFileSync(join(dir, "config.json"), "utf8"));
    assert.deepEqual(rawConfig.contextPolicy, { roles: { champion: { autoCompactWindow: 300_000 } } });
    assert.deepEqual(rawConfig.contextPolicyLabs, {
      default: { coldWakeHandoff: { minIdleMs: 60_000, minContextTokens: 200_000 }, asleepMailBatchMs: 120_000 },
      roles: { champion: { coldWakeHandoff: { minIdleMs: 60_000, minContextTokens: 200_000 }, asleepMailBatchMs: 120_000 } },
    });

    // Verify Point 3 over live RPC: routine mail to cold stopped Champion holds wake,
    // and clearing the role policy (Labs toggle OFF) expedites it immediately.
    await client2.request("stop", { beeId: small.beeId });
    await waitFor(async () => (await client2.request<ViewResult>("view", { beeId: small.beeId })).runtime?.state === "stopped", "small stopped again");
    await daemon.stop();
    const db2 = new DatabaseSync(join(dir, "core.sqlite3"));
    db2.prepare("UPDATE bees SET last_output_at = ? WHERE id = ?").run(Date.now() - 90 * 60_000, small.beeId);
    db2.close();

    daemon = await startDaemon(dir);
    const client3 = await daemon.client();
    const routineMsg = await client3.request<SendRpcResult>("send", { beeId: small.beeId, body: "routine status ping", sender: champ.beeId });
    await new Promise((r) => setTimeout(r, 400));
    const heldView = await client3.request<ViewResult>("view", { beeId: small.beeId });
    assert.equal(heldView.runtime?.state, "stopped", "routine mail to cold Champion must stay held during asleepMailBatchMs");

    await client3.request<ContextPolicySetResult>("contextPolicy.set", { role: "champion", policy: null });
    await client3.request<ContextPolicySetResult>("contextPolicy.set", { policy: null });
    await waitFor(async () => {
      const m = await client3.request<MailboxResult>("mailbox", { beeId: small.beeId, includeDelivered: true });
      return m.messages.some((row) => row.id === routineMsg.messageId && row.deliveredAt !== null);
    }, "held routine mail expedited and delivered after clearing policy", 15_000);
  } finally {
    if (daemon) await daemon.stop().catch(() => undefined);
    cleanup();
    rmSync(root, { recursive: true, force: true });
  }
});
