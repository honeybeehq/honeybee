import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BUILTIN_AGENTS } from "../src/config.ts";
import { RpcError, type MailboxResult, type SendRpcResult, type SpawnResult, type SwapAccountResult, type ViewResult } from "../src/protocol.ts";
import type { AccountAddResult, AccountGetResult, AccountListResult, AccountPinClearResult, AccountPinListResult, AccountPinSetResult } from "../src/protocol.ts";
import { makeDaemonDir, startDaemon, waitFor, type DaemonHandle } from "./helpers.ts";

const STUB = fileURLToPath(new URL("./fixtures/agy-acp-stub.mjs", import.meta.url));
type Client = Awaited<ReturnType<DaemonHandle["client"]>>;

async function rejects(fn: () => Promise<unknown>, code: string, detail?: Record<string, unknown>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    assert.ok(err instanceof RpcError, `expected RpcError, got ${String(err)}`);
    assert.equal(err.code, code, err.message);
    if (detail) for (const [key, value] of Object.entries(detail)) assert.deepEqual(err.details?.[key], value, key);
    return;
  }
  assert.fail(`expected ${code}`);
}

function stubLog(path: string): Array<Record<string, unknown>> {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);
}

function promptTexts(path: string): string[] {
  return stubLog(path).flatMap((m) => m.method === "session/prompt" ? [String(((m.params as { prompt: Array<{ text: string }> }).prompt[0])?.text ?? "")] : []);
}

function writeFakeApiKeyLogin(home: string, name: string): void {
  mkdirSync(join(home, ".gemini", "antigravity-cli"), { recursive: true });
  writeFileSync(join(home, ".gemini", "antigravity-cli", "honeybee-auth.json"), JSON.stringify({ method: "gemini-api-key", apiKey: `fake-test-key-${name}` }));
}

function setStop(home: string, shape: Record<string, unknown> | null): void {
  const path = join(home, "agy-stub-stop.json");
  if (shape === null) rmSync(path, { force: true });
  else writeFileSync(path, JSON.stringify(shape));
}

async function rig(): Promise<{ client: Client; daemon: DaemonHandle; dir: string; log: string; cleanup: () => void; account: (name: string) => Promise<{ id: string; home: string }> }> {
  const { dir, cleanup } = makeDaemonDir();
  const log = join(dir, "agy-stub.ndjson");
  const command = join(dir, "agy");
  writeFileSync(command, `#!/bin/sh\nexec "${process.execPath}" "${STUB}" "$@"\n`);
  chmodSync(command, 0o755);
  const config = JSON.parse(readFileSync(join(dir, "config.json"), "utf8")) as { agents?: Record<string, unknown> };
  writeFileSync(join(dir, "config.json"), JSON.stringify({ ...config, agents: { ...config.agents, agy: { ...BUILTIN_AGENTS.agy!, command, env: { ...BUILTIN_AGENTS.agy!.env, AGY_STUB_LOG: log } } } }));
  const daemon = await startDaemon(dir, { env: { HIVE_GATEWAYS_DISABLE: "1" } });
  const client = await daemon.client();
  const account = async (name: string) => {
    const added = await client.request<AccountAddResult>("account.add", { harness: "agy", label: name });
    writeFakeApiKeyLogin(added.account.homePath, name);
    await client.request("account.capture", { id: added.account.id });
    return { id: added.account.id, home: added.account.homePath };
  };
  return { client, daemon, dir, log, cleanup, account };
}

test("agy accounts are never chosen automatically: no auto, no rr, no automatic admission", { timeout: 120_000 }, async () => {
  const { client, daemon, dir, cleanup, account } = await rig();
  try {
    const unbound = await client.request<SpawnResult>("spawn", { name: "agy-unbound", agent: "agy", cwd: dir, args: ["acp"] });
    assert.equal(unbound.account ?? null, null, "with no agy account the bee runs unbound, as before");
    await account("a");
    await account("b");
    await rejects(() => client.request("spawn", { name: "agy-auto", agent: "agy", cwd: dir, args: ["acp"] }), "account_unavailable", { reason: "agy_account_required" });
    await rejects(() => client.request("spawn", { name: "agy-auto2", agent: "agy", cwd: dir, args: ["acp"], account: "auto" }), "account_unavailable", { reason: "agy_account_required" });
    await rejects(() => client.request("spawn", { name: "agy-rr", agent: "agy", cwd: dir, args: ["acp"], account: "rr" }), "invalid_request");
    await rejects(() => client.request("spawn", { name: "agy-rr2", agent: "agy-rr", cwd: dir, args: ["acp"] }), "invalid_request");
    await rejects(() => client.request("account.admission.acquire", { harness: "agy", operation: "spawn", idempotencyKey: "acq-1", target: { node: "test-node", workId: "w-1", expectedGeneration: 0 }, allocationContext: { source: "test" } }), "account_unavailable", { reason: "agy_account_required" });
  } finally {
    await daemon.stop();
    cleanup();
  }
});

test("an agy rate limit ends the turn typed, holds the message, never rotates, and an explicit move replays it on another account", { timeout: 240_000 }, async () => {
  const { client, daemon, dir, log, cleanup, account } = await rig();
  try {
    const a = await account("a");
    const b = await account("b");
    const view = async (beeId: string) => client.request<ViewResult>("view", { beeId });
    const { beeId } = await client.request<SpawnResult>("spawn", { name: "agy-held", agent: "agy", cwd: dir, args: ["acp", "--dangerously-skip-permissions"], account: a.id });
    await waitFor(async () => (await view(beeId)).view.runtimeState === "idle" ? true : null, "agy booted on account a", 60_000);
    const firstSession = (await view(beeId)).bee?.providerSessionId;
    assert.match(String(firstSession), /^agy-session-/);

    setStop(a.home, { shape: "refusal" });
    const held = await client.request<SendRpcResult>("send", { beeId, body: "held message one" });
    const stopped = await waitFor(async () => {
      const current = await view(beeId);
      return current.view.turnStop?.held ? current : null;
    }, "typed rate-limited turn end", 60_000);
    assert.deepEqual(stopped.view.turnStop, {
      reason: "rate_limited", stopReason: "refusal", errorCode: null, detail: "agy ended the turn with stopReason refusal",
      resetsAt: null, retryAfterSeconds: null, account: a.id, generation: stopped.view.generation, at: stopped.view.turnStop!.at,
      held: true, heldMessageIds: [held.messageId], recoveryId: stopped.view.turnStop!.recoveryId,
    });
    assert.ok(stopped.view.flags.includes("resource_blocked"));
    assert.equal(stopped.view.runtimeState, "idle");

    const later = await client.request<SendRpcResult>("send", { beeId, body: "queued behind the limit" });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    assert.equal(promptTexts(log).some((text) => text.includes("queued behind the limit")), false, "later mail is not delivered into a rate-limited session");
    const { messages } = await client.request<MailboxResult>("mailbox", { beeId });
    assert.equal(messages.find((m) => m.id === later.messageId)?.deliveredAt ?? null, null, "and stays in the mailbox");
    assert.equal((await view(beeId)).bee?.account, a.id, "no automatic rotation to account b");
    const limited = await client.request<AccountGetResult>("account.get", { id: a.id });
    assert.deepEqual(limited.rateLimit && [limited.rateLimit.resetsAt, limited.rateLimit.beeId, limited.rateLimit.generation], [null, beeId, stopped.view.generation], "the account row carries the limit with an unknown reset");

    await rejects(() => client.request("bee.swapAccount", { beeId, account: "auto" }), "invalid_request");
    const moved = await client.request<SwapAccountResult>("bee.swapAccount", { beeId, account: b.id, idempotencyKey: "move-to-b" });
    assert.deepEqual([moved.from, moved.to, moved.action, moved.transcript], [a.id, b.id, "stop_then_revive", "fresh"]);
    const again = await client.request<SwapAccountResult>("bee.swapAccount", { beeId, account: b.id, idempotencyKey: "move-to-b" });
    assert.equal(again.commandId, moved.commandId, "the idempotency key returns the original move");

    await waitFor(async () => promptTexts(log).some((text) => text.includes("queued behind the limit")) ? true : null, "held and queued mail delivered on account b", 60_000);
    const texts = promptTexts(log);
    const heldAt = texts.flatMap((text, index) => text.includes("held message one") ? [index] : []);
    const queuedAt = texts.findIndex((text) => text.includes("queued behind the limit"));
    assert.equal(heldAt.length, 2, "the held message is replayed once after the move");
    assert.ok(heldAt[1]! < queuedAt, "in FIFO order before later mail");
    await waitFor(async () => (await view(beeId)).view.runtimeState === "idle" && !(await view(beeId)).view.turnStop ? true : null, "normal turn on b clears the stop", 60_000);
    const after = await view(beeId);
    assert.equal(after.bee?.account, b.id);
    assert.notEqual(after.bee?.providerSessionId, firstSession, "a new agy session on account b: a's session lives in a's home");
    assert.equal(after.view.flags.includes("resource_blocked"), false);
  } finally {
    await daemon.stop();
    cleanup();
  }
});

test("an agy rate limit with a stated reset retries in place at that time; unknown stops and auth errors surface typed", { timeout: 240_000 }, async () => {
  const { client, daemon, dir, log, cleanup, account } = await rig();
  try {
    const a = await account("a");
    const view = async (beeId: string) => client.request<ViewResult>("view", { beeId });
    const { beeId } = await client.request<SpawnResult>("spawn", { name: "agy-reset", agent: "agy", cwd: dir, args: ["acp"], account: a.id });
    await waitFor(async () => (await view(beeId)).view.runtimeState === "idle" ? true : null, "agy booted", 60_000);

    const resetAt = new Date(Date.now() + 6000);
    setStop(a.home, { shape: "rate_limit_error", resetTime: resetAt.toISOString(), retryDelay: "6s" });
    const held = await client.request<SendRpcResult>("send", { beeId, body: "retry me at reset" });
    const stopped = await waitFor(async () => (await view(beeId)).view.turnStop?.held ? (await view(beeId)).view.turnStop : null, "rate limited with a reset", 60_000);
    assert.deepEqual([stopped.reason, stopped.errorCode, stopped.resetsAt, stopped.retryAfterSeconds, stopped.heldMessageIds], ["rate_limited", 429, resetAt.getTime(), 6, [held.messageId]]);
    setStop(a.home, null);
    const before = promptTexts(log).filter((text) => text.includes("retry me at reset")).length;
    await waitFor(async () => promptTexts(log).filter((text) => text.includes("retry me at reset")).length > before || promptTexts(log).some((text) => text.includes("Continue the interrupted turn")) ? true : null, "in-place retry after agy's stated reset", 60_000);
    assert.ok(Date.now() >= resetAt.getTime(), "never before the reset agy stated");
    await waitFor(async () => (await view(beeId)).view.runtimeState === "idle" && !(await view(beeId)).view.turnStop ? true : null, "retried turn ends normally", 60_000);
    assert.equal((await view(beeId)).bee?.account, a.id, "the retry stays on the same account");

    setStop(a.home, { shape: "unknown_stop", stopReason: "context_exhausted" });
    await client.request("send", { beeId, body: "unknown stop" });
    const unknown = await waitFor(async () => (await view(beeId)).view.turnStop?.reason === "unknown_stop_reason" ? (await view(beeId)).view.turnStop : null, "typed unknown stop reason", 60_000);
    assert.deepEqual([unknown.stopReason, unknown.held, unknown.heldMessageIds], ["context_exhausted", false, []]);

    setStop(a.home, { shape: "unknown_error", message: "Internal error" });
    await client.request("send", { beeId, body: "unknown error" });
    await waitFor(async () => {
      const stop = (await view(beeId)).view.turnStop;
      return stop?.reason === "unknown_stop_reason" && stop.errorCode === -32603 ? true : null;
    }, "typed unknown error", 60_000);

    setStop(a.home, { shape: "auth_error" });
    await client.request("send", { beeId, body: "signed out" });
    await waitFor(async () => (await view(beeId)).view.flags.includes("auth_needed") ? true : null, "session auth error flags the bee", 60_000);
    await waitFor(async () => (await client.request<AccountGetResult>("account.get", { id: a.id })).account.status === "auth_needed" ? true : null, "signed-out is learned from the session's own auth error", 30_000);
    setStop(a.home, null);
  } finally {
    await daemon.stop();
    cleanup();
  }
});

test("an agy account pinned to a Project or Champion is inherited by its workers and subagents; a pin never blocks an explicit move", { timeout: 240_000 }, async () => {
  const { client, daemon, dir, cleanup, account } = await rig();
  try {
    const a = await account("a");
    const b = await account("b");
    const view = async (beeId: string) => client.request<ViewResult>("view", { beeId });
    await rejects(() => client.request("account.pin.set", { scope: "team", id: "x", account: a.id }), "invalid_request");
    await client.request("account.add", { harness: "stub", label: "not-agy" });
    await rejects(() => client.request("account.pin.set", { scope: "project", id: "p-1", account: "stub-not-agy" }), "harness_mismatch");

    const projectPin = await client.request<AccountPinSetResult>("account.pin.set", { scope: "project", id: "p-1", account: a.id, idempotencyKey: "pin-p1" });
    assert.deepEqual([projectPin.pin.scope, projectPin.pin.id, projectPin.pin.harness, projectPin.pin.account], ["project", "p-1", "agy", a.id]);
    await client.request("account.pin.set", { scope: "champion", id: "kal", account: b.id });
    assert.deepEqual((await client.request<AccountPinListResult>("account.pin.list", {})).pins.map((pin) => `${pin.scope}:${pin.id}=${pin.account}`), [`champion:kal=${b.id}`, `project:p-1=${a.id}`]);

    const worker = await client.request<SpawnResult>("spawn", { name: "p1-worker", agent: "agy", cwd: dir, args: ["acp"], tags: ["apiary:project=p-1", "apiary:role=worker"] });
    assert.equal(worker.account, a.id, "a Project worker runs on the Project's pinned account");
    assert.deepEqual((await view(worker.beeId)).view.accountPin, { scope: "project", id: "p-1", account: a.id });

    const champion = await client.request<SpawnResult>("spawn", { name: "kal", agent: "agy", cwd: dir, args: ["acp"], tags: ["apiary:champion=kal", "apiary:role=champion"] });
    assert.equal(champion.account, b.id, "the Champion's session runs on the Champion's pinned account");
    const subagent = await client.request<SpawnResult>("spawn", { name: "kal-sub", agent: "agy", cwd: dir, args: ["acp"], parentId: champion.beeId });
    assert.equal(subagent.account, b.id, "a Champion's subagent inherits the pin through its parent");
    assert.deepEqual((await view(subagent.beeId)).view.accountPin, { scope: "champion", id: "kal", account: b.id });
    const grandchild = await client.request<SpawnResult>("spawn", { name: "kal-sub-sub", agent: "agy", cwd: dir, args: ["acp"], parentId: subagent.beeId });
    assert.equal(grandchild.account, b.id, "and so do its own subagents");
    const champWorker = await client.request<SpawnResult>("spawn", { name: "p1-by-kal", agent: "agy", cwd: dir, args: ["acp"], parentId: champion.beeId, tags: ["apiary:project=p-1"] });
    assert.equal(champWorker.account, a.id, "a Project pin wins over the spawning Champion's pin");

    const explicit = await client.request<SpawnResult>("spawn", { name: "p1-explicit", agent: "agy", cwd: dir, args: ["acp"], tags: ["apiary:project=p-1"], account: b.id });
    assert.equal(explicit.account, b.id, "an explicit account at spawn wins over the pin");

    const claude = await client.request<SpawnResult>("spawn", { name: "p1-stub", agent: "stub", cwd: dir, tags: ["apiary:project=p-1"], account: null });
    assert.equal((await view(claude.beeId)).view.accountPin, undefined, "an agy pin does not show on other harnesses' bees");

    await waitFor(async () => (await view(worker.beeId)).view.runtimeState === "idle" ? true : null, "pinned worker booted", 60_000);
    const moved = await client.request<SwapAccountResult>("bee.swapAccount", { beeId: worker.beeId, account: b.id });
    assert.equal(moved.to, b.id, "a pin does not forbid moving one session");
    assert.equal((await view(worker.beeId)).bee?.account, b.id);
    assert.equal((await view(champWorker.beeId)).bee?.account, a.id, "the move applies to that session only");
    assert.deepEqual((await view(worker.beeId)).view.accountPin, { scope: "project", id: "p-1", account: a.id }, "the row still shows the pin it was started under");

    const accountA = await client.request<AccountGetResult>("account.get", { id: a.id });
    assert.deepEqual(accountA.pins?.map((pin) => `${pin.scope}:${pin.id}`), ["project:p-1"]);
    assert.equal(accountA.rateLimit, null);
    assert.equal(accountA.agyAuthMethod, "gemini-api-key", "the row names the account's sign-in method, never its key");
    assert.doesNotMatch(JSON.stringify(accountA), /fake-test-key/);
    const listed = await client.request<AccountListResult>("account.list", { harness: "agy" });
    assert.deepEqual(listed.pins?.map((pin) => pin.account).sort(), [a.id, b.id].sort());
    assert.deepEqual(listed.agyAuthMethods, { [a.id]: "gemini-api-key", [b.id]: "gemini-api-key" });

    assert.deepEqual(await client.request<AccountPinClearResult>("account.pin.clear", { scope: "champion", id: "kal" }), { cleared: true });
    assert.equal((await client.request<AccountPinClearResult>("account.pin.clear", { scope: "champion", id: "kal" })).cleared, false);
    await rejects(() => client.request("spawn", { name: "kal-sub-2", agent: "agy", cwd: dir, args: ["acp"], parentId: champion.beeId }), "account_unavailable", { reason: "agy_account_required" });
  } finally {
    await daemon.stop();
    cleanup();
  }
});
