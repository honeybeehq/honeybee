import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildExtractiveHandoffContext,
  openCoreStore,
  renderHandoffSeed,
} from "../../core/src/index.ts";
import {
  contextPolicyOf,
  ContextPolicyError,
  effectiveContextPolicy,
  sameContextPolicy,
  writeContextPolicy,
} from "../src/contextPolicy.ts";
import {
  readChampionMemory,
  readLastContextTokens,
  readLatestCompactSummary,
} from "../src/coldWake.ts";
import type {
  ContextPolicySetResult,
  DeployInfoResult,
  MailboxResult,
  SendRpcResult,
  SpawnResult,
  ViewResult,
} from "../src/protocol.ts";
import { makeDaemonDir, startDaemon, waitFor, type DaemonHandle } from "./helpers.ts";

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
    const cleared = writeContextPolicy(configPath, { role: "champion" }, null);
    assert.equal(effectiveContextPolicy(cleared, null, "champion").coldWakeHandoff, undefined);
    assert.equal(effectiveContextPolicy(cleared, null, "champion").asleepMailBatchMs, undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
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
      assert.equal(store.asleepMailBatchWakeAt(bee.id, s1.message.enqueuedAt), t0 + 120_000);

      // Routine mail #2 at +40s keeps the fixed window (does NOT slide to +160s).
      now = t0 + 40_000;
      const s2 = store.send(bee.id, "routine status 2", { sender: "worker-2", urgency: "next" });
      assert.equal(s2.wakeCommand?.nextAttemptAt, t0 + 120_000);

      // Human / operator mail at +45s bypasses and expedites immediately.
      now = t0 + 45_000;
      const s3 = store.send(bee.id, "human urgent check", { sender: "operator", urgency: "next" });
      assert.equal(s3.wakeCommand?.nextAttemptAt, now);
      assert.equal(s3.wakeCommand?.args.reason, undefined);
      assert.equal(store.asleepMailBatchWakeAt(bee.id, s1.message.enqueuedAt), null);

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
  const { mkdirSync } = await import("node:fs");
  mkdirSync(champCwd, { recursive: true });
  mkdirSync(smallCwd, { recursive: true });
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
    const firstChamp = await client.request<SendRpcResult>("send", { beeId: champ.beeId, body: "initial setup" });
    const firstSmall = await client.request<SendRpcResult>("send", { beeId: small.beeId, body: "initial setup" });
    await waitFor(async () => {
      const m1 = await client.request<MailboxResult>("mailbox", { beeId: champ.beeId, includeDelivered: true });
      const m2 = await client.request<MailboxResult>("mailbox", { beeId: small.beeId, includeDelivered: true });
      return m1.messages.some((m) => m.id === firstChamp.messageId && m.deliveredAt !== null)
        && m2.messages.some((m) => m.id === firstSmall.messageId && m.deliveredAt !== null);
    }, "initial turns delivered");

    await client.request("stop", { beeId: champ.beeId });
    await client.request("stop", { beeId: small.beeId });
    await waitFor(async () => {
      const v1 = await client.request<ViewResult>("view", { beeId: champ.beeId });
      const v2 = await client.request<ViewResult>("view", { beeId: small.beeId });
      return v1.runtime?.state === "stopped" && v2.runtime?.state === "stopped";
    }, "both stopped");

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
    appendFileSync(
      smallLog,
      JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "small" }], usage: { input_tokens: 100, cache_read_input_tokens: 40_000 } } }) + "\n",
    );

    // Backdate last_output_at by 90m in SQLite to simulate a 90m cold idle stop.
    await daemon.stop();
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(join(dir, "core.sqlite3"));
    const ninetyMinAgo = Date.now() - 90 * 60_000;
    db.prepare("UPDATE bees SET last_output_at = ? WHERE id IN (?, ?)").run(ninetyMinAgo, champ.beeId, small.beeId);
    db.close();

    daemon = await startDaemon(dir);
    const client2 = await daemon.client();

    // Send an operator message (bypasses asleep-mail batch delay) to both Champions.
    const wakeChamp = await client2.request<SendRpcResult>("send", { beeId: champ.beeId, body: "check canary now", sender: "operator" });
    const wakeSmall = await client2.request<SendRpcResult>("send", { beeId: small.beeId, body: "check small now", sender: "operator" });

    await waitFor(async () => {
      const m1 = await client2.request<MailboxResult>("mailbox", { beeId: champ.beeId, includeDelivered: true });
      const m2 = await client2.request<MailboxResult>("mailbox", { beeId: small.beeId, includeDelivered: true });
      return m1.messages.some((m) => m.id === wakeChamp.messageId && m.deliveredAt !== null)
        && m2.messages.some((m) => m.id === wakeSmall.messageId && m.deliveredAt !== null);
    }, "wakes delivered", 20_000);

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
    assert.ok(readFileSync(join(dir, "config.json"), "utf8").includes("coldWakeHandoff"));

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

    // Clearing policy (Labs toggle OFF) expedites the held wake immediately.
    await client3.request<ContextPolicySetResult>("contextPolicy.set", { role: "champion", policy: null });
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
