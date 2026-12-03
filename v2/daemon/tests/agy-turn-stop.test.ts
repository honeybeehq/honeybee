import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BUILTIN_AGENTS } from "../src/config.ts";
import { RpcError, type WatchFrame, type DeployInfoResult, type SendRpcResult, type SpawnResult, type SwapAccountResult, type ViewResult } from "../src/protocol.ts";
import type { AccountAddResult, AccountGetResult, AccountListResult, AccountPinClearResult, AccountPinListResult, AccountPinSetResult } from "../src/protocol.ts";
import { makeDaemonDir, startDaemon, waitFor, type DaemonHandle } from "./helpers.ts";
import { openCoreStore } from "../../core/src/index.ts";
import { versionProbeEnv } from "../src/versionProbe.ts";

const STUB = fileURLToPath(new URL("./fixtures/agy-acp-stub.mjs", import.meta.url));
type Client = Awaited<ReturnType<DaemonHandle["client"]>>;

const AGY_ADD_FIX = /there is no agy account on this node yet; add one \(in Apiary: Add account, then Antigravity; or hive account add agy <label>\)/;
const AGY_OWN_FIX = /agy never runs on this computer's own agy sign-in; leave the account out to have an agy account chosen/;

async function rejects(fn: () => Promise<unknown>, code: string, message?: RegExp): Promise<RpcError> {
  try {
    await fn();
  } catch (err) {
    assert.ok(err instanceof RpcError, `expected RpcError, got ${String(err)}`);
    assert.equal(err.code, code, err.message);
    if (message) assert.match(err.message, message);
    return err;
  }
  return assert.fail(`expected ${code}`);
}

function stubLog(path: string): Array<Record<string, unknown>> {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);
}

function unansweredPrompts(path: string): number {
  const rows = stubLog(path);
  const answered = new Set(rows.flatMap((m) => "answered" in m ? [m.answered] : []));
  return rows.filter((m) => m.method === "session/prompt" && !answered.has(m.id)).length;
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

async function rig(beforeStart?: (dir: string) => void): Promise<{ client: Client; daemon: DaemonHandle; dir: string; log: string; cleanup: () => void; account: (name: string) => Promise<{ id: string; home: string }> }> {
  const extra = mkdtempSync(join(tmpdir(), "hb-agy-champ-"));
  const made = makeDaemonDir({ champions: { homesDir: join(extra, "champion-homes") }, transcripts: { segments: { storeDir: join(extra, "objects") } } });
  const dir = made.dir;
  const cleanup = () => { made.cleanup(); rmSync(extra, { recursive: true, force: true }); };
  const log = join(dir, "agy-stub.ndjson");
  const command = join(dir, "agy");
  writeFileSync(command, `#!/bin/sh\nexec "${process.execPath}" "${STUB}" "$@"\n`);
  chmodSync(command, 0o755);
  const config = JSON.parse(readFileSync(join(dir, "config.json"), "utf8")) as { agents?: Record<string, unknown> };
  const agySpec = { ...BUILTIN_AGENTS.agy!, command, env: { ...BUILTIN_AGENTS.agy!.env, AGY_STUB_LOG: log } };
  writeFileSync(join(dir, "config.json"), JSON.stringify({ ...config, agents: { ...config.agents, agy: agySpec, gemini: { ...agySpec, adapter: "agy" } } }));
  beforeStart?.(dir);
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

test("agy accounts are chosen like the other harnesses: auto and rr pick a signed-in agy account, no account at all says add one, and the computer's own sign-in is still refused", { timeout: 180_000 }, async () => {
  const { client, daemon, dir, cleanup, account } = await rig();
  try {
    assert.ok((await client.request<DeployInfoResult>("deployInfo")).capabilities.includes("agy.auto_account.v1"));
    const refusal = await rejects(() => client.request("spawn", { name: "agy-none-anywhere", agent: "agy", cwd: dir, args: ["acp"] }), "agy_account_required", AGY_ADD_FIX);
    assert.equal(refusal.details?.fix, "add_account");
    await rejects(() => client.request("spawn", { name: "agy-auto-none", agent: "agy", cwd: dir, args: ["acp"], account: "auto" }), "agy_account_required", AGY_ADD_FIX);
    const own = await rejects(() => client.request("spawn", { name: "agy-null-anywhere", agent: "agy", cwd: dir, args: ["acp"], account: null }), "agy_account_required", AGY_OWN_FIX);
    assert.equal(own.details?.fix, "choose_account");

    const a = await account("a");
    const only = await client.request<SpawnResult>("spawn", { name: "agy-only", agent: "agy", cwd: dir, args: ["acp"] });
    assert.equal(only.account, a.id, "with one agy account and no pin the session runs on it");
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: only.beeId })).view.runtimeState === "idle" ? true : null, "it starts on that account", 60_000);

    const b = await account("b");
    const picked = await client.request<SpawnResult>("spawn", { name: "agy-auto", agent: "agy", cwd: dir, args: ["acp"], account: "auto" });
    assert.ok([a.id, b.id].includes(picked.account!), "auto picks one of the agy accounts");
    assert.ok(picked.accountReason, "with the selector's reason, as for the other harnesses");
    const rr1 = await client.request<SpawnResult>("spawn", { name: "agy-rr-1", agent: "agy", cwd: dir, args: ["acp"], account: "rr" });
    const rr2 = await client.request<SpawnResult>("spawn", { name: "agy-rr-2", agent: "agy", cwd: dir, args: ["acp"], account: "rr" });
    assert.deepEqual([rr1.account, rr2.account].sort(), [a.id, b.id].sort(), "rr takes turns across the agy accounts");
    const embedded = await client.request<SpawnResult>("spawn", { name: "agy-rr-token", agent: "agy-rr", cwd: dir, args: ["acp"] });
    assert.ok([a.id, b.id].includes(embedded.account!));
    await client.request("account.pause", { id: a.id });
    const unpaused = await client.request<SpawnResult>("spawn", { name: "agy-after-pause", agent: "agy", cwd: dir, args: ["acp"] });
    assert.equal(unpaused.account, b.id, "a paused account is skipped, as for the other harnesses");
    await rejects(() => client.request("spawn", { name: "agy-null", agent: "agy", cwd: dir, args: ["acp"], account: null }), "agy_account_required", AGY_OWN_FIX);
    await rejects(() => client.request("account.admission.acquire", { harness: "agy", operation: "spawn", idempotencyKey: "acq-1", target: { node: "test-node", workId: "w-1", expectedGeneration: 0 }, allocationContext: { source: "test" } }), "agy_account_required", /pass exactly one agy account in onlyAccountIds/);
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

    const watch = await daemon.client();
    const frames: WatchFrame[] = [];
    watch.onEvent = (frame: WatchFrame) => frames.push(frame);
    await watch.request("watch");
    const putsOfA = () => frames.flatMap((frame) => frame.type === "delta" ? frame.events : []).filter((event) => event.kind === "account.put" && (event.payload.account as { id: string }).id === a.id);
    setStop(a.home, { shape: "rate_limit_error" });
    const held = await client.request<SendRpcResult>("send", { beeId, body: "held message one" });
    const stopped = await waitFor(async () => {
      const current = await view(beeId);
      return current.view.turnStop?.held ? current : null;
    }, "typed rate-limited turn end", 60_000);
    assert.deepEqual(stopped.view.turnStop, {
      reason: "rate_limited", stopReason: null, errorCode: 429, detail: "matched error code 429: Resource has been exhausted (e.g. check quota).",
      resetsAt: null, retryAfterSeconds: null, account: a.id, generation: stopped.view.generation, at: stopped.view.turnStop!.at,
      held: true, heldMessageIds: [held.messageId], recoveryId: stopped.view.turnStop!.recoveryId,
    });
    assert.ok(stopped.view.flags.includes("resource_blocked"));
    assert.equal(stopped.view.runtimeState, "idle");

    await new Promise((resolve) => setTimeout(resolve, 1500));
    assert.equal(promptTexts(log).filter((text) => text.includes("held message one")).length, 1, "nothing resends the held message by itself");
    assert.equal((await view(beeId)).bee?.account, a.id, "no automatic rotation to account b");
    await waitFor(() => putsOfA().some((event) => event.payload.reason === "agy rate limit held") ? true : null, "a held rate limit re-publishes the account after the hold (with its reset) exists", 10_000);
    watch.close();
    const limited = await client.request<AccountGetResult>("account.get", { id: a.id });
    assert.deepEqual(limited.rateLimit && [limited.rateLimit.resetsAt, limited.rateLimit.beeId, limited.rateLimit.generation], [null, beeId, stopped.view.generation], "the account row carries the limit with an unknown reset");

    await rejects(() => client.request("bee.swapAccount", { beeId, account: "auto" }), "invalid_request");
    const moved = await client.request<SwapAccountResult>("bee.swapAccount", { beeId, account: b.id, idempotencyKey: "move-to-b" });
    assert.deepEqual([moved.from, moved.to, moved.action, moved.transcript], [a.id, b.id, "stop_then_revive", "fresh"]);
    const again = await client.request<SwapAccountResult>("bee.swapAccount", { beeId, account: b.id, idempotencyKey: "move-to-b" });
    assert.equal(again.commandId, moved.commandId, "the idempotency key returns the original move");

    await waitFor(async () => promptTexts(log).filter((text) => text.includes("held message one")).length === 2 ? true : null, "held message replayed on account b", 60_000);
    await waitFor(async () => (await view(beeId)).view.runtimeState === "idle" && !(await view(beeId)).view.turnStop ? true : null, "normal turn on b clears the stop", 60_000);
    const after = await view(beeId);
    assert.equal(after.bee?.account, b.id);
    assert.notEqual(after.bee?.providerSessionId, firstSession, "a new agy session on account b: a's session lives in a's home");
    await waitFor(async () => (await view(beeId)).view.flags.includes("resource_blocked") ? null : true, "a normal turn on b clears resource_blocked", 30_000);
  } finally {
    await daemon.stop();
    cleanup();
  }
});

test("a stated reset is recorded but never resumes by itself; refusal holds without an account limit; unknown stops, provider errors sent as the reply, and auth errors surface typed", { timeout: 240_000 }, async () => {
  const { client, daemon, dir, log, cleanup, account } = await rig();
  try {
    const a = await account("a");
    const view = async (beeId: string) => client.request<ViewResult>("view", { beeId });
    const { beeId } = await client.request<SpawnResult>("spawn", { name: "agy-reset", agent: "agy", cwd: dir, args: ["acp"], account: a.id });
    await waitFor(async () => (await view(beeId)).view.runtimeState === "idle" ? true : null, "agy booted", 60_000);
    const sentCount = (text: string) => promptTexts(log).filter((prompt) => prompt.includes(text)).length;

    const watch = await daemon.client();
    const frames: WatchFrame[] = [];
    watch.onEvent = (frame: WatchFrame) => frames.push(frame);
    await watch.request("watch");
    const putsOfA = () => frames.flatMap((frame) => frame.type === "delta" ? frame.events : []).filter((event) => event.kind === "account.put" && (event.payload.account as { id: string }).id === a.id).map((event) => event.payload.account as { exhaustedAt: number | null });
    const resetAt = new Date(Date.now() + 3000);
    setStop(a.home, { shape: "rate_limit_error", resetTime: resetAt.toISOString(), retryDelay: "3s" });
    const held = await client.request<SendRpcResult>("send", { beeId, body: "held past the reset" });
    const stopped = await waitFor(async () => (await view(beeId)).view.turnStop?.held ? (await view(beeId)).view.turnStop : null, "rate limited with a reset", 60_000);
    assert.deepEqual([stopped.reason, stopped.errorCode, stopped.resetsAt, stopped.retryAfterSeconds, stopped.heldMessageIds], ["rate_limited", 429, resetAt.getTime(), 3, [held.messageId]]);
    assert.equal((await client.request<AccountGetResult>("account.get", { id: a.id })).rateLimit?.resetsAt, resetAt.getTime(), "the stated reset is recorded on the account");
    setStop(a.home, null);
    await new Promise((resolve) => setTimeout(resolve, resetAt.getTime() - Date.now() + 3000));
    assert.equal(sentCount("held past the reset"), 1, "the reset passing does not resend the held message");
    assert.equal((await view(beeId)).view.turnStop?.held, true, "the turn stays held after the reset");
    const retried = await client.request<SwapAccountResult>("bee.swapAccount", { beeId, account: a.id });
    assert.deepEqual([retried.from, retried.to, retried.transcript], [a.id, a.id, "none"], "the explicit retry stays on the account and its session");
    await waitFor(async () => sentCount("held past the reset") > 1 || promptTexts(log).some((text) => text.includes("Continue the interrupted turn")) ? true : null, "explicit retry delivers the held turn", 60_000);
    await waitFor(async () => (await view(beeId)).view.runtimeState === "idle" && !(await view(beeId)).view.turnStop ? true : null, "retried turn ends normally", 60_000);
    await waitFor(async () => (await client.request<AccountGetResult>("account.get", { id: a.id })).rateLimit === null ? true : null, "a successful turn clears the account limit", 30_000);
    await waitFor(() => putsOfA().some((row) => row.exhaustedAt === null) && putsOfA().some((row) => row.exhaustedAt !== null) ? true : null, "the limit ending is published as account.put (exhaustedAt null), after the put that set it", 10_000);
    const lastSet = putsOfA().map((row) => row.exhaustedAt !== null).lastIndexOf(true);
    assert.ok(putsOfA().slice(lastSet + 1).some((row) => row.exhaustedAt === null), "the clearing put comes after the last limiting put");
    watch.close();

    setStop(a.home, { shape: "refusal" });
    const refused = await client.request<SendRpcResult>("send", { beeId, body: "refuse me" });
    const refusal = await waitFor(async () => (await view(beeId)).view.turnStop?.reason === "refusal" ? (await view(beeId)) : null, "typed refusal", 60_000);
    assert.deepEqual([refusal.view.turnStop?.stopReason, refusal.view.turnStop?.held, refusal.view.turnStop?.heldMessageIds], ["refusal", true, [refused.messageId]], "a refusal holds the message");
    assert.equal(refusal.view.flags.includes("resource_blocked"), false, "a refusal is not a rate limit");
    assert.equal((await client.request<AccountGetResult>("account.get", { id: a.id })).rateLimit, null, "and sets no limit on the account");
    setStop(a.home, null);
    const promptsBeforeRelease = promptTexts(log).length;
    await client.request<SwapAccountResult>("bee.swapAccount", { beeId, account: a.id });
    await waitFor(async () => (await view(beeId)).view.runtimeState === "idle" && !(await view(beeId)).view.turnStop && promptTexts(log).length > promptsBeforeRelease && unansweredPrompts(log) === 0 ? true : null, "refused turn released explicitly", 60_000);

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

    const replyError = "\n\u26a0 INVALID_ARGUMENT (code 400): * GenerateContentRequest.tools[0].function_declarations[32].parameters.properties[props].items: missing field.\n";
    setStop(a.home, { shape: "reply_error", text: replyError });
    await client.request("send", { beeId, body: "provider error as text" });
    const provider = await waitFor(async () => (await view(beeId)).view.turnStop?.reason === "provider_error" ? (await view(beeId)).view.turnStop : null, "typed provider error from an error-only reply", 60_000);
    assert.deepEqual([provider.stopReason, provider.errorCode, provider.detail, provider.held, provider.heldMessageIds], ["end_turn", 400, replyError.trim(), false, []]);
    assert.equal((await view(beeId)).view.flags.includes("resource_blocked"), false, "a provider error is not a rate limit");
    setStop(a.home, null);
    await client.request("send", { beeId, body: "after the provider error" });
    await waitFor(async () => (await view(beeId)).view.runtimeState === "idle" && !(await view(beeId)).view.turnStop && promptTexts(log).some((text) => text.includes("after the provider error")) && unansweredPrompts(log) === 0 ? true : null, "the next turn runs normally", 60_000);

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

test("a new message supersedes a held turn and is delivered; a still-limited agy holds again, one attempt per sent message", { timeout: 240_000 }, async () => {
  const { client, daemon, dir, log, cleanup, account } = await rig();
  try {
    const a = await account("a");
    const view = async (beeId: string) => client.request<ViewResult>("view", { beeId });
    const { beeId } = await client.request<SpawnResult>("spawn", { name: "agy-supersede", agent: "agy", cwd: dir, args: ["acp"], account: a.id });
    await waitFor(async () => (await view(beeId)).view.runtimeState === "idle" ? true : null, "agy booted", 60_000);
    const sentCount = (text: string) => promptTexts(log).filter((prompt) => prompt.includes(text)).length;
    for (const shape of ["rate_limit_error", "refusal"]) {
      setStop(a.home, { shape });
      const first = await client.request<SendRpcResult>("send", { beeId, body: `${shape} first` });
      const held = await waitFor(async () => (await view(beeId)).view.turnStop?.heldMessageIds.includes(first.messageId) ? (await view(beeId)).view.turnStop : null, `${shape}: first message held`, 60_000);
      const firstRecovery = held.recoveryId;
      const second = await client.request<SendRpcResult>("send", { beeId, body: `${shape} second` });
      const reheld = await waitFor(async () => (await view(beeId)).view.turnStop?.heldMessageIds.includes(second.messageId) ? (await view(beeId)).view.turnStop : null, `${shape}: second message delivered, still limited, held again`, 60_000);
      assert.deepEqual(reheld.heldMessageIds, [second.messageId], `${shape}: the new hold is for the new message only`);
      assert.equal(sentCount(`${shape} first`), 1, `${shape}: the superseded message is not resent`);
      assert.equal(sentCount(`${shape} second`), 1, `${shape}: one attempt per sent message`);
      const snapshot = await client.request<{ quotaRecoveries?: Array<{ id: string; state: string; reason: string | null }> }>("snapshot", {});
      assert.deepEqual(snapshot.quotaRecoveries?.filter((row) => row.id === firstRecovery).map((row) => [row.state, row.reason]), [["cancelled", "superseded_by_message"]], `${shape}: the first hold ends typed`);
      setStop(a.home, null);
      const third = await client.request<SendRpcResult>("send", { beeId, body: `${shape} third` });
      await waitFor(async () => {
        const current = await view(beeId);
        return current.view.runtimeState === "idle" && !current.view.turnStop && sentCount(`${shape} third`) === 1 && unansweredPrompts(log) === 0 ? true : null;
      }, `${shape}: once agy answers, the next message runs normally`, 60_000);
      void third;
    }
  } finally {
    await daemon.stop();
    cleanup();
  }
});

test("a machine restart while a turn is held keeps the stop visible; sending again works", { timeout: 240_000 }, async () => {
  const { client: first, daemon: firstDaemon, dir, log, cleanup, account } = await rig();
  let daemon: DaemonHandle = firstDaemon;
  try {
    const a = await account("a");
    const { beeId } = await first.request<SpawnResult>("spawn", { name: "agy-restart", agent: "agy", cwd: dir, args: ["acp"], account: a.id });
    await waitFor(async () => (await first.request<ViewResult>("view", { beeId })).view.runtimeState === "idle" ? true : null, "agy booted", 60_000);
    setStop(a.home, { shape: "rate_limit_error" });
    const held = await first.request<SendRpcResult>("send", { beeId, body: "held across a restart" });
    const before = await waitFor(async () => (await first.request<ViewResult>("view", { beeId })).view.turnStop?.held ? (await first.request<ViewResult>("view", { beeId })) : null, "held", 60_000);
    const pid = before.runtime?.pid;
    assert.ok(pid, "runtime pid");
    first.close();
    await daemon.kill();
    process.kill(pid!, "SIGKILL");
    await waitFor(() => { try { process.kill(pid!, 0); return null; } catch { return true; } }, "agy runtime gone", 10_000);
    daemon = await startDaemon(dir, { env: { HIVE_GATEWAYS_DISABLE: "1" } });
    const client = await daemon.client();
    const after = await waitFor(async () => {
      const current = await client.request<ViewResult>("view", { beeId });
      return current.view.runtimeState === "stopped" ? current : null;
    }, "runtime reconciled stopped after the restart", 30_000);
    assert.equal(after.view.exitCause, "machine_restart");
    assert.equal(after.view.turnStop?.reason, "rate_limited", "the stop and its reason are still shown");
    assert.deepEqual(after.view.turnStop?.heldMessageIds, [held.messageId], "the stopped message is still marked as held, not done");
    assert.ok(after.view.flags.includes("resource_blocked"));
    setStop(a.home, null);
    await client.request("send", { beeId, body: "after the restart" });
    await waitFor(async () => {
      const current = await client.request<ViewResult>("view", { beeId });
      return current.view.runtimeState === "idle" && !current.view.turnStop && promptTexts(log).some((text) => text.includes("after the restart")) ? true : null;
    }, "sending again revives the bee and the message runs", 60_000);
    assert.equal(promptTexts(log).filter((text) => text.includes("held across a restart")).length, 1, "the stopped message was not silently replayed");
    client.close();
  } finally {
    await daemon.stop();
    cleanup();
  }
});

test("a bee created with the old print-mode args revives cleanly over ACP", { timeout: 180_000 }, async () => {
  const { client, daemon, dir, log, cleanup, account } = await rig();
  try {
    const a = await account("a");
    const view = async (beeId: string) => client.request<ViewResult>("view", { beeId });
    const legacy = ["--print=", "--input-format", "stream-json", "--output-format", "stream-json", "--dangerously-skip-permissions", "--print-timeout", "12h", "--model", "gemini-4-argon", "--conversation", "old-print-id"];
    const { beeId } = await client.request<SpawnResult>("spawn", { name: "agy-legacy", agent: "agy", cwd: dir, args: legacy, account: a.id });
    await waitFor(async () => (await view(beeId)).view.runtimeState === "idle" ? true : null, "legacy-args bee booted", 60_000);
    assert.deepEqual((await view(beeId)).bee?.args, legacy, "the stored args are left as they were");
    const boots = () => stubLog(log).filter((m) => Array.isArray(m.argv));
    assert.deepEqual(boots().at(-1)?.argv, ["acp"], "agy runs acp with the print plumbing stripped");
    const configs = () => stubLog(log).filter((m) => m.method === "session/set_config_option").map((m) => (m.params as { configId: string; value: string }));
    assert.deepEqual(configs().map((c) => [c.configId, c.value]), [["model", "gemini-4-argon"]], "--model still reaches the ACP session");
    const generation = (await view(beeId)).view.generation!;
    await client.request("stop", { beeId });
    await waitFor(async () => (await view(beeId)).view.runtimeState === "stopped" ? true : null, "stopped", 30_000);
    await client.request("send", { beeId, body: "after revive" });
    await waitFor(async () => {
      const current = await view(beeId);
      return current.view.generation! > generation && current.view.runtimeState === "idle" && promptTexts(log).some((text) => text.includes("after revive")) ? true : null;
    }, "revived over ACP and answered", 60_000);
    assert.deepEqual(boots().at(-1)?.argv, ["acp"]);
    assert.ok(stubLog(log).some((m) => m.method === "session/resume"), "the revive resumes its ACP session, not the old print --conversation id");
    assert.equal(stubLog(log).some((m) => m.method === "session/resume" && JSON.stringify(m.params).includes("old-print-id")), false);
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

    const watch = await daemon.client();
    const frames: WatchFrame[] = [];
    watch.onEvent = (frame: WatchFrame) => frames.push(frame);
    await watch.request("watch");
    const puts = (id: string) => frames.flatMap((frame) => frame.type === "delta" ? frame.events : []).filter((event) => event.kind === "account.put" && (event.payload.account as { id: string }).id === id).length;
    const putsBefore = puts(a.id);
    const projectPin = await client.request<AccountPinSetResult>("account.pin.set", { scope: "project", id: "p-1", account: a.id, idempotencyKey: "pin-p1" });
    await waitFor(() => puts(a.id) > putsBefore ? true : null, "pin set re-publishes the pinned account (account.put)", 10_000);
    const repinBefore = { a: puts(a.id), b: puts(b.id) };
    await client.request("account.pin.set", { scope: "project", id: "p-repin", account: a.id });
    await client.request("account.pin.set", { scope: "project", id: "p-repin", account: b.id });
    await waitFor(() => puts(a.id) >= repinBefore.a + 2 && puts(b.id) > repinBefore.b ? true : null, "a re-pin re-publishes both the old and the new account", 10_000);
    const clearBefore = puts(b.id);
    await client.request("account.pin.clear", { scope: "project", id: "p-repin" });
    await waitFor(() => puts(b.id) > clearBefore ? true : null, "pin clear re-publishes the account", 10_000);
    watch.close();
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
    const unpinnedSub = await client.request<SpawnResult>("spawn", { name: "kal-sub-2", agent: "agy", cwd: dir, args: ["acp"], parentId: champion.beeId });
    assert.ok([a.id, b.id].includes(unpinnedSub.account!), "with the pin cleared the subagent gets an agy account chosen automatically");

    await client.request("account.pin.set", { scope: "champion", id: "vera", account: b.id });
    await client.request("champion.put", { id: "vera", name: "Vera", agent: "agy", idempotencyKey: "champ-vera" });
    const started = await client.request<{ beeId: string }>("champion.start", { id: "vera", idempotencyKey: "start-vera" });
    assert.equal((await view(started.beeId)).bee?.account, b.id, "champion.start resolves the Champion's pin");
    assert.deepEqual((await view(started.beeId)).view.accountPin, { scope: "champion", id: "vera", account: b.id });
    const veraSub = await client.request<SpawnResult>("spawn", { name: "vera-sub", agent: "agy", cwd: dir, args: ["acp"], parentId: started.beeId });
    assert.equal(veraSub.account, b.id, "a subagent of a started Champion inherits its pin");
    await client.request("champion.put", { id: "nopin", name: "No Pin", agent: "agy", idempotencyKey: "champ-nopin" });
    const nopin = await client.request<{ beeId: string }>("champion.start", { id: "nopin", idempotencyKey: "start-nopin" });
    assert.ok([a.id, b.id].includes((await view(nopin.beeId)).bee!.account!), "a Champion with no pin starts on an automatically chosen agy account");
    const stubWorker = await client.request<SpawnResult>("spawn", { name: "p1-stub-handoff", agent: "stub", cwd: dir, tags: ["apiary:project=p-1"], account: null });
    const stubView = await waitFor(async () => { const v = await view(stubWorker.beeId); return v.view.runtimeState === "idle" ? v : null; }, "stub worker idle", 60_000);
    const handoff = await client.request<{ to?: { account?: string | null } }>("bee.handoff", { beeId: stubWorker.beeId, idempotencyKey: "h-p1", expected: { generation: stubView.runtime!.generation, agent: "stub" }, target: { agent: "agy" } });
    void handoff;
    await waitFor(async () => (await view(stubWorker.beeId)).bee?.account === a.id ? true : null, "a handoff to agy with no account resolves the Project pin from the bee's tags", 60_000);
    const external = await client.request<SpawnResult>("spawn", { name: "kernel-worker", agent: "agy", cwd: dir, args: ["acp"], parentId: "remote-orchestrator-id", parentExternal: true, tags: ["apiary:project=p-1", "apiary:role=worker"] });
    assert.equal(external.account, a.id, "a worker whose orchestrator lives on another node resolves the pin from its own Project tag");

    const spare = await account("spare");
    await client.request("account.pin.set", { scope: "project", id: "p-spare", account: spare.id });
    await client.request("account.remove", { id: spare.id });
    assert.deepEqual((await client.request<AccountPinListResult>("account.pin.list", { scope: "project", id: "p-spare" })).pins, [], "removing an account clears its pins");
    const spareWorker = await client.request<SpawnResult>("spawn", { name: "p-spare-worker", agent: "agy", cwd: dir, args: ["acp"], tags: ["apiary:project=p-spare"] });
    assert.ok([a.id, b.id].includes(spareWorker.account!), "a pin to a removed account no longer applies; the worker gets an agy account chosen automatically");
  } finally {
    await daemon.stop();
    cleanup();
  }
});

test("an agy bee stored without an account is held at start, typed agy_account_required, keeps its mail, and starts once bound", { timeout: 180_000 }, async () => {
  let beeId = "";
  const { client, daemon, log, cleanup, account } = await rig((dir) => {
    const store = openCoreStore(join(dir, "core.sqlite3"));
    try {
      beeId = store.createBee({ id: "old-unbound-agy", name: "old-unbound", agent: "agy", substrate: "hsr", cwd: dir, args: ["acp"] }).bee.id;
      store.enqueueCommand("spawn", beeId);
      store.send(beeId, "written before agy needed an account");
      store.setFlag(beeId, "resource_blocked", "an unrelated resource block already open");
    } finally {
      store.close();
    }
  });
  try {
    const view = async () => client.request<ViewResult & { flagDetails?: Array<{ flag: string; detail: string; code?: string }> }>("view", { beeId });
    const held = await waitFor(async () => (await view()).view.accountRequired ? await view() : null, "the unbound agy bee is held with a typed reason", 30_000);
    assert.equal(held.bee?.account ?? null, null);
    assert.deepEqual(held.view.accountRequired, { code: "agy_account_required", message: "this agy session has no agy account; bind one with hive bee swap-account old-unbound <agy account>" }, "the view names the reason even while another resource_blocked flag is open");
    assert.ok(held.view.flags.includes("resource_blocked"));
    assert.equal(held.view.waitingForYou, true, "the hold asks a person to act");
    await client.request("send", { beeId, body: "sent while held" });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    assert.equal(stubLog(log).some((m) => Array.isArray(m.argv)), false, "no agy process starts while the session has no account");
    const mailbox = await client.request<{ messages: Array<{ body: string; deliveredAt: number | null }> }>("mailbox", { beeId });
    assert.deepEqual(mailbox.messages.map((m) => [m.body, m.deliveredAt]), [["written before agy needed an account", null], ["sent while held", null]], "held mail stays queued and visible");
    const a = await account("a");
    const bound = await client.request<SwapAccountResult>("bee.swapAccount", { beeId, account: a.id });
    assert.equal(bound.to, a.id);
    await waitFor(async () => promptTexts(log).some((text) => text.includes("sent while held")) ? true : null, "once bound, the session starts and delivers its mail in order", 60_000);
    assert.ok(promptTexts(log).findIndex((text) => text.includes("written before")) < promptTexts(log).findIndex((text) => text.includes("sent while held")));
    await waitFor(async () => (await view()).view.accountRequired ? null : true, "binding clears the reason", 30_000);
  } finally {
    await daemon.stop();
    cleanup();
  }
});

test("this computer's own agy sign-in is never used: native add, import and importExisting are refused with the sign-in fix", { timeout: 180_000 }, async () => {
  const { client, daemon, dir, cleanup } = await rig();
  try {
    const home = readdirSync(dir).find((name) => name.startsWith("test-home-"));
    assert.ok(home, "the isolated daemon HOME");
    const vendor = join(dir, home!, ".gemini", "antigravity-cli");
    mkdirSync(vendor, { recursive: true });
    writeFileSync(join(vendor, "honeybee-auth.json"), JSON.stringify({ method: "oauth-personal" }));
    writeFileSync(join(vendor, "antigravity-oauth-token"), JSON.stringify({ access_token: "fake-access", refresh_token: "fake-refresh", expiry: new Date(Date.now() + 3_600_000).toISOString() }));
    const SIGNIN = /hive account login <account>, or use Add account in Apiary/;
    await rejects(() => client.request("account.add", { harness: "agy", native: true }), "agy_native_unsupported", /not supported yet \(HON-54\)/);
    await rejects(() => client.request("account.add", { harness: "agy", native: true }), "agy_native_unsupported", SIGNIN);
    await rejects(() => client.request("account.import", { harness: "agy" }), "agy_native_import_refused", SIGNIN);
    await rejects(() => client.request("account.add", { harness: "agy", label: "copy-mine", importExisting: true }), "agy_native_import_refused", SIGNIN);
    assert.deepEqual((await client.request<AccountListResult>("account.list", { harness: "agy" })).accounts, [], "no refusal created an account");
    await rejects(() => client.request("spawn", { name: "agy-own-signin", agent: "agy", cwd: dir, args: ["acp"] }), "agy_account_required", AGY_ADD_FIX);
    await rejects(() => client.request("spawn", { name: "agy-own-auto", agent: "agy", cwd: dir, args: ["acp"], account: "auto" }), "agy_account_required", AGY_ADD_FIX);
    await rejects(() => client.request("spawn", { name: "agy-own-none", agent: "agy", cwd: dir, args: ["acp"], account: null }), "agy_account_required", AGY_OWN_FIX);
    await rejects(() => client.request("account.admission.acquire", { harness: "agy", operation: "spawn", idempotencyKey: "acq-own", target: { node: "test-node", workId: "w-own", expectedGeneration: 0 }, allocationContext: { source: "test" } }), "agy_account_required");
  } finally {
    await daemon.stop();
    cleanup();
  }
});

test("a live agy runtime whose bee lost its account across a daemon restart gets no turns and is stopped", { timeout: 240_000 }, async () => {
  const first = await rig();
  let daemon: DaemonHandle = first.daemon;
  const { dir, log, cleanup, account } = first;
  try {
    const a = await account("a");
    const { beeId } = await first.client.request<SpawnResult>("spawn", { name: "agy-adopted", agent: "agy", cwd: dir, args: ["acp"], account: a.id });
    const ready = await waitFor(async () => { const v = await first.client.request<ViewResult>("view", { beeId }); return v.view.runtimeState === "idle" ? v : null; }, "agy booted on its account", 60_000);
    const generation = ready.view.generation;
    first.client.close();
    await daemon.kill();
    const db = new DatabaseSync(join(dir, "core.sqlite3"));
    db.prepare("UPDATE bees SET account = NULL WHERE id = ?").run(beeId);
    db.close();
    daemon = await startDaemon(dir, { env: { HIVE_GATEWAYS_DISABLE: "1" } });
    const client = await daemon.client();
    const adopted = await waitFor(async () => { const v = await client.request<ViewResult>("view", { beeId }); return v.view.runtimeState === "idle" && v.view.generation === generation ? v : null; }, "the new daemon adopts the live runtime", 60_000);
    assert.equal(adopted.bee?.account ?? null, null);
    assert.deepEqual(adopted.view.accountRequired?.code, "agy_account_required", "the view names the reason");
    await client.request("send", { beeId, body: "must not reach an unbound agy" });
    const stopped = await waitFor(async () => { const v = await client.request<ViewResult>("view", { beeId }); return v.view.runtimeState === "stopped" ? v : null; }, "the unbound live runtime is stopped instead of given a turn", 60_000);
    assert.equal(stopped.view.exitCause, "stopped_by_system");
    await new Promise((resolve) => setTimeout(resolve, 1500));
    assert.equal(promptTexts(log).some((text) => text.includes("must not reach an unbound agy")), false, "no prompt reached agy");
    const mailbox = await client.request<{ messages: Array<{ body: string; deliveredAt: number | null }> }>("mailbox", { beeId });
    assert.deepEqual(mailbox.messages.filter((m) => m.body === "must not reach an unbound agy").map((m) => m.deliveredAt), [null], "the message stays queued");
    assert.equal((await client.request<ViewResult>("view", { beeId })).view.runtimeState, "stopped", "and the restart is held");
    client.close();
  } finally {
    await daemon.stop();
    cleanup();
  }
});

test("an agy bee given --mcp-config gets its servers through agy's own mcp_config.json in a folder of its own, so agy loads their tools on demand; sse is refused and the token stays out of ACP and the logs", { timeout: 180_000 }, async () => {
  const { client, daemon, dir, log, cleanup, account } = await rig();
  try {
    assert.ok((await client.request<DeployInfoResult>("deployInfo")).capabilities.includes("agy.mcp_config.v1"));
    const a = await account("a");
    mkdirSync(join(a.home, ".gemini", "config", "skills"), { recursive: true });
    writeFileSync(join(a.home, ".gemini", "config", "mcp_config.json"), JSON.stringify({ mcpServers: { own: { command: "/usr/local/bin/own", args: [] }, local: { command: "/usr/local/bin/old", args: [] } } }));
    const token = "Bearer kernel-token-c0ffee";
    const configPath = join(dir, "bee-mcp.json");
    writeFileSync(configPath, JSON.stringify({ mcpServers: {
      "apiary-kernel": { type: "http", url: "http://127.0.0.1:9/mcp", headers: { Authorization: token } },
      local: { command: "/usr/local/bin/foundation", args: ["mcp"] },
      stream: { type: "sse", url: "http://127.0.0.1:9/sse" },
    } }));
    const { beeId } = await client.request<SpawnResult>("spawn", { name: "agy-mcp", agent: "agy", cwd: dir, args: ["acp", "--mcp-config", configPath], account: a.id });
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId })).view.runtimeState === "idle" ? true : null, "agy booted", 60_000);
    const boot = stubLog(log).find((m) => Array.isArray(m.argv)) as { argv: string[] };
    assert.equal(boot.argv.includes("--mcp-config"), false, "agy itself never sees --mcp-config");
    const sessionNew = stubLog(log).find((m) => m.method === "session/new") as { params: { mcpServers: unknown[] } };
    assert.deepEqual(sessionNew.params.mcpServers, [], "no server goes through session/new, where agy would load every tool up front and drop the largest");

    const sessionDir = join(a.home, ".gemini-sessions", beeId);
    const placed = stubLog(log).find((m) => "geminiDir" in m) as { geminiDir: string };
    assert.equal(placed.geminiDir, sessionDir, "agy runs in the session's own folder");
    assert.equal(lstatSync(join(sessionDir, "antigravity-cli")).isSymbolicLink(), false, "antigravity-cli is the session's own folder");
    assert.equal(realpathSync(join(sessionDir, "antigravity-cli", "honeybee-auth.json")), realpathSync(join(a.home, ".gemini", "antigravity-cli", "honeybee-auth.json")), "the sign-in stays the account's");
    const wrote = stubLog(log).find((m) => "mcpDir" in m) as { mcpDir: string; mcpFiles: string[] };
    assert.equal(wrote.mcpDir, realpathSync(join(sessionDir, "antigravity-cli", "mcp")), "agy writes its tool definitions inside the session's folder");
    assert.deepEqual(wrote.mcpFiles.map((name) => name.split("/")[0]), ["apiary-kernel", "local", "own"]);
    assert.equal(existsSync(join(a.home, ".gemini", "antigravity-cli", "mcp")), false, "and never in the account's");
    assert.equal(realpathSync(join(sessionDir, "config", "skills")), realpathSync(join(a.home, ".gemini", "config", "skills")), "the account's skills are the session's");
    const file = join(sessionDir, "config", "mcp_config.json");
    assert.equal(lstatSync(file).isSymbolicLink(), false);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { mcpServers: {
      own: { command: "/usr/local/bin/own", args: [] },
      local: { command: "/usr/local/bin/foundation", args: ["mcp"] },
      "apiary-kernel": { type: "http", url: "http://127.0.0.1:9/mcp", headers: { Authorization: token } },
    } }, "the account's own servers stay, the session's win a shared name, and sse is left out");
    assert.equal(JSON.parse(readFileSync(join(a.home, ".gemini", "config", "mcp_config.json"), "utf8")).mcpServers["apiary-kernel"], undefined, "the account's file is not written");

    const daemonLog = () => daemon.output() + readFileSync(join(dir, "hived.log"), "utf8");
    assert.ok(daemonLog().includes(`agy.mcp_config.refused bee=${beeId} file=${configPath} server=stream reason=sse transport`), "the sse entry is refused in the log");
    assert.equal(readFileSync(log, "utf8").includes("kernel-token-c0ffee"), false, "not in what agy receives over ACP");
    assert.equal(daemonLog().includes("kernel-token-c0ffee"), false, "not in the daemon log");
    const sessionLogPath = (await client.request<ViewResult>("view", { beeId })).bee?.sessionLogPath;
    assert.ok(sessionLogPath);
    assert.equal(readFileSync(sessionLogPath, "utf8").includes("kernel-token-c0ffee"), false, "not in the session log");

    await client.request("delete", { beeId });
    await waitFor(() => !existsSync(sessionDir) ? true : null, "deleting the bee removes its agy folder", 30_000);
    assert.equal(existsSync(join(a.home, ".gemini", "antigravity-cli")), true, "and leaves the account's own files");
  } finally {
    await daemon.stop();
    cleanup();
  }
});

test("two agy sessions of one account write their MCP tool definitions to folders of their own, and a session folder from before that is upgraded when the bee starts again", { timeout: 240_000 }, async () => {
  const { client, daemon, dir, log, cleanup, account } = await rig();
  try {
    const a = await account("a");
    const vendor = join(a.home, ".gemini", "antigravity-cli");
    mkdirSync(join(vendor, "conversations"));
    writeFileSync(join(vendor, "conversations", "conv-1.pb"), "a conversation");
    const configPath = join(dir, "bee-mcp.json");
    writeFileSync(configPath, JSON.stringify({ mcpServers: { "apiary-kernel": { type: "http", url: "http://127.0.0.1:9/mcp" }, foundation: { command: "/usr/local/bin/foundation", args: ["mcp"] } } }));
    const view = (beeId: string) => client.request<ViewResult>("view", { beeId });
    const spawn = (name: string) => client.request<SpawnResult>("spawn", { name, agent: "agy", cwd: dir, args: ["acp", "--mcp-config", configPath], account: a.id });
    const [one, two] = await Promise.all([spawn("agy-mcp-one"), spawn("agy-mcp-two")]);
    for (const { beeId } of [one, two]) {
      await waitFor(async () => (await view(beeId)).view.runtimeState === "idle" ? true : null, `agy ${beeId} booted`, 60_000);
    }
    const sessionDir = (beeId: string) => join(a.home, ".gemini-sessions", beeId);
    const mcpDir = (beeId: string) => join(sessionDir(beeId), "antigravity-cli", "mcp");
    const wrote = () => stubLog(log).filter((m) => "mcpDir" in m) as Array<{ mcpDir: string; pid: number; mcpFiles: string[] }>;
    assert.equal(wrote().length, 2);
    assert.equal(new Set(wrote().map((m) => m.mcpDir)).size, 2, "the two agy processes wrote two different folders on disk");
    assert.deepEqual(wrote().map((m) => m.mcpDir).sort(), [one.beeId, two.beeId].map((beeId) => realpathSync(mcpDir(beeId))).sort(), "each agy wrote inside its own session's folder");
    for (const { beeId } of [one, two]) {
      const mine = wrote().find((m) => m.mcpDir === realpathSync(mcpDir(beeId)))!;
      assert.equal(lstatSync(join(sessionDir(beeId), "antigravity-cli")).isSymbolicLink(), false);
      assert.equal(lstatSync(mcpDir(beeId)).isSymbolicLink(), false);
      assert.deepEqual(readdirSync(mcpDir(beeId)).sort(), ["apiary-kernel", "foundation"]);
      for (const server of ["apiary-kernel", "foundation"]) {
        assert.deepEqual(readdirSync(join(mcpDir(beeId), server)), [`tools-${mine.pid}.json`], "the other agy clearing and writing the same server's folder did not touch this one");
      }
      assert.equal(readFileSync(join(sessionDir(beeId), "antigravity-cli", "conversations", "conv-1.pb"), "utf8"), "a conversation", "conversations stay the account's");
    }
    assert.equal(existsSync(join(vendor, "mcp")), false, "the account's own folder got no tool definitions");

    await client.request("stop", { beeId: one.beeId });
    await waitFor(async () => (await view(one.beeId)).view.runtimeState === "stopped" ? true : null, "the first stopped", 30_000);
    rmSync(join(sessionDir(one.beeId), "antigravity-cli"), { recursive: true });
    symlinkSync(vendor, join(sessionDir(one.beeId), "antigravity-cli"));
    await client.request("send", { beeId: one.beeId, body: "after the upgrade" });
    await waitFor(async () => wrote().length === 3 && (await view(one.beeId)).view.runtimeState === "idle" ? true : null, "the first started again from its old folder", 60_000);
    assert.ok(stubLog(log).some((m) => m.method === "session/resume"), "it resumed its session");
    assert.equal(lstatSync(join(sessionDir(one.beeId), "antigravity-cli")).isSymbolicLink(), false, "the old link is now the session's own folder");
    assert.equal(wrote().at(-1)!.mcpDir, realpathSync(mcpDir(one.beeId)));
    assert.equal(existsSync(join(vendor, "mcp")), false, "nothing was written through the old link");
    assert.equal(readFileSync(join(vendor, "conversations", "conv-1.pb"), "utf8"), "a conversation", "and the account's files are all there");
    assert.equal(existsSync(join(vendor, "honeybee-auth.json")), true);
    const other = wrote().find((m) => m.mcpDir === realpathSync(mcpDir(two.beeId)))!;
    assert.deepEqual(readdirSync(join(mcpDir(two.beeId), "apiary-kernel")), [`tools-${other.pid}.json`], "the running session's folder was not touched by the other's restart");
  } finally {
    await daemon.stop();
    cleanup();
  }
});

test("two agy sessions of one account never start at the same moment: the second waits until the first is past its start, and a session of another account does not wait", { timeout: 180_000 }, async () => {
  const { client, daemon, dir, log, cleanup, account } = await rig((made) => {
    const config = JSON.parse(readFileSync(join(made, "config.json"), "utf8")) as { agents: Record<string, { env: Record<string, string> }> };
    config.agents.agy!.env.AGY_STUB_SETUP_DELAY_MS = "1500";
    writeFileSync(join(made, "config.json"), JSON.stringify(config));
  });
  try {
    const a = await account("a");
    const b = await account("b");
    const spawn = (name: string, accountId: string) => client.request<SpawnResult>("spawn", { name, agent: "agy", cwd: dir, args: ["acp"], account: accountId });
    const [first, second, other] = await Promise.all([spawn("agy-one", a.id), spawn("agy-two", a.id), spawn("agy-other", b.id)]);
    for (const { beeId } of [first, second, other]) {
      await waitFor(async () => (await client.request<ViewResult>("view", { beeId })).view.runtimeState === "idle" ? true : null, `agy ${beeId} booted`, 60_000);
    }
    const rows = stubLog(log);
    const started = rows.filter((m) => "startedAt" in m) as Array<{ startedAt: number; pid: number; startedIn: string }>;
    const setUp = new Map((rows.filter((m) => "sessionSetUpAt" in m) as Array<{ sessionSetUpAt: number; pid: number }>).map((m) => [m.pid, m.sessionSetUpAt]));
    assert.equal(started.length, 3);
    const onA = started.filter((m) => m.startedIn === join(a.home, ".gemini")).sort((x, y) => x.startedAt - y.startedAt);
    assert.equal(onA.length, 2);
    assert.ok(onA[1]!.startedAt >= setUp.get(onA[0]!.pid)!, `the second session of the account started ${onA[1]!.startedAt - setUp.get(onA[0]!.pid)!} ms after the first was set up`);
    const daemonLog = daemon.output() + readFileSync(join(dir, "hived.log"), "utf8");
    const held = [first.beeId, second.beeId].filter((beeId) => daemonLog.includes(`runtime.start.held bee=${beeId} account=${a.id} code=agy_account_starting`));
    assert.equal(held.length, 1, "exactly one of the two waited");
    assert.ok(daemonLog.includes(`runtime.start.released bee=${held[0]} code=agy_account_starting`));
    assert.equal(daemonLog.includes(`runtime.start.held bee=${other.beeId}`), false, "another account's session is not held");
  } finally {
    await daemon.stop();
    cleanup();
  }
});

test("an agy bee given --append-system-prompt sends it as agy's system prompt on every session it starts or resumes, and never when agy does not advertise it", { timeout: 240_000 }, async () => {
  const { client, daemon, dir, log, cleanup, account } = await rig();
  try {
    assert.ok((await client.request<DeployInfoResult>("deployInfo")).capabilities.includes("agy.system_prompt.v1"));
    const a = await account("a");
    const b = await account("b");
    const view = async (beeId: string) => client.request<ViewResult>("view", { beeId });
    const role = "You are the worker for task demo.\nReport to your orchestrator.";
    const setups = () => stubLog(log).filter((m) => m.method === "session/new" || m.method === "session/resume") as Array<{ method: string; params: Record<string, unknown> }>;
    const appended = (m: { params: Record<string, unknown> }) => ((m.params._meta as { antigravity?: { systemPrompt?: { append?: unknown } } } | undefined)?.antigravity?.systemPrompt?.append);

    const { beeId } = await client.request<SpawnResult>("spawn", { name: "agy-role", agent: "agy", cwd: dir, args: ["acp", "--append-system-prompt", role, "--model", "gemini-4-neon"], account: a.id });
    await waitFor(async () => (await view(beeId)).view.runtimeState === "idle" ? true : null, "agy booted with a system prompt", 60_000);
    assert.equal(stubLog(log).some((m) => Array.isArray(m.argv) && (m.argv as string[]).some((arg) => arg.includes("append-system-prompt") || arg.includes("worker for task demo"))), false, "agy itself never sees the flag or its text");
    assert.deepEqual(setups().map((m) => [m.method, appended(m)]), [["session/new", role]]);
    const firstSession = (await view(beeId)).bee?.providerSessionId;

    await client.request("stop", { beeId });
    await waitFor(async () => (await view(beeId)).view.runtimeState === "stopped" ? true : null, "stopped", 30_000);
    await client.request("send", { beeId, body: "after revive" });
    await waitFor(async () => setups().length === 2 && (await view(beeId)).view.runtimeState === "idle" ? true : null, "revived and resumed", 60_000);
    assert.deepEqual(setups().map((m) => [m.method, appended(m)]).at(-1), ["session/resume", role], "a revive resumes the session with the same system prompt");

    await client.request<SwapAccountResult>("bee.swapAccount", { beeId, account: b.id });
    await waitFor(async () => {
      const current = await view(beeId);
      return setups().length === 3 && current.bee?.account === b.id && /^agy-session-/.test(String(current.bee?.providerSessionId)) && current.bee?.providerSessionId !== firstSession && current.view.runtimeState === "idle" ? true : null;
    }, "moved to b on a fresh session", 60_000);
    assert.deepEqual(setups().map((m) => [m.method, appended(m)]).at(-1), ["session/new", role], "the fresh session after swap-account carries the system prompt");

    const quiet = await account("quiet");
    writeFileSync(join(quiet.home, "agy-stub-no-system-prompt"), "");
    const before = setups().length;
    const { beeId: plainId } = await client.request<SpawnResult>("spawn", { name: "agy-no-advert", agent: "agy", cwd: dir, args: ["acp", "--append-system-prompt", role], account: quiet.id });
    await waitFor(async () => (await view(plainId)).view.runtimeState === "idle" ? true : null, "agy without the advertisement booted", 60_000);
    const unadvertised = setups().slice(before);
    assert.equal(unadvertised.length, 1);
    assert.equal("_meta" in unadvertised[0]!.params, false, "an agy that does not advertise systemPrompt.append gets no _meta");
  } finally {
    await daemon.stop();
    cleanup();
  }
});

test("the node.harnesses version probe runs agy --version with agy's auto-update disabled", () => {
  const env = versionProbeEnv(["agy"], { PATH: "/usr/bin" }, "/scratch");
  assert.equal(env.AGY_CLI_DISABLE_AUTO_UPDATE, "true");
  assert.equal(env.HOME, "/scratch/home");
  assert.equal(versionProbeEnv(["claude"], {}, "/scratch").AGY_CLI_DISABLE_AUTO_UPDATE, undefined);
});

test("an agent with another name on the agy adapter is held and refused exactly like agy", { timeout: 180_000 }, async () => {
  const { client, daemon, dir, cleanup } = await rig((dataDir) => {
    const store = openCoreStore(join(dataDir, "core.sqlite3"));
    try {
      store.createBee({ id: "old-gemini", name: "old-gemini", agent: "gemini", substrate: "hsr", cwd: dataDir, args: ["acp"] });
      store.createBee({ id: "plain-stub", name: "plain-stub", agent: "stub", substrate: "hsr", cwd: dataDir });
    } finally {
      store.close();
    }
  });
  try {
    await rejects(() => client.request("spawn", { name: "gemini-unbound", agent: "gemini", cwd: dir, args: ["acp"] }), "agy_account_required", AGY_ADD_FIX);
    await rejects(() => client.request("spawn", { name: "gemini-null", agent: "gemini", cwd: dir, args: ["acp"], account: null }), "agy_account_required", AGY_OWN_FIX);
    const gemini = await client.request<ViewResult>("view", { beeId: "old-gemini" });
    assert.equal(gemini.view.accountRequired?.code, "agy_account_required", "the view follows the configured adapter, not the agent name");
    const listed = (await client.request<{ views: ViewResult[] }>("list", {})).views.find((row) => row.bee?.id === "old-gemini");
    assert.equal(listed?.view.accountRequired?.code, "agy_account_required", "list rows agree with view");
    assert.equal((await client.request<ViewResult>("view", { beeId: "plain-stub" })).view.accountRequired, undefined, "other adapters never carry it");
  } finally {
    await daemon.stop();
    cleanup();
  }
});
