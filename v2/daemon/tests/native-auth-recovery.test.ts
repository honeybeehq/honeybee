import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AccountGetResult, AccountLoginStartResult, AccountVerifyResult, MailboxResult, SendRpcResult, SpawnResult, ViewResult } from "../src/protocol.ts";
import type { RpcClient } from "../../cli/src/client.ts";
import { makeDaemonDir, startDaemon, waitFor, type DaemonHandle } from "./helpers.ts";

const here = dirname(fileURLToPath(import.meta.url));
const FAKE_CLAUDE = join(here, "..", "..", "driver-hsr", "test-agent", "fake-claude.mjs");

async function usageStub() {
  const state = { status: 429, calls: 0 };
  const server = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      if (request.url?.startsWith("/api/oauth/usage")) {
        state.calls += 1;
        if (state.status === 200) {
          response.writeHead(200, { "Content-Type": "application/json" });
          response.end(JSON.stringify({ five_hour: { utilization: 12 }, seven_day: { utilization: 24 } }));
          return;
        }
        if (state.status === 401) {
          response.writeHead(401, { "Content-Type": "application/json" });
          response.end(JSON.stringify({ error: "unauthorized" }));
          return;
        }
        response.writeHead(state.status, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ error: "rate_limited" }));
        return;
      }
      response.writeHead(404);
      response.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${port}`, state, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

function makeFakeClaudeCli(root: string, stateFile: string): string {
  const script = join(root, "fake-claude-cli");
  writeFileSync(
    script,
    `#!/bin/sh
if [ "$1" = "auth" ] && [ "$2" = "status" ]; then
  if [ -f ${JSON.stringify(stateFile)} ] && [ "$(cat ${JSON.stringify(stateFile)})" = "signed_in" ]; then
    printf '{"loggedIn":true,"authMethod":"claude.ai"}\\n'
    exit 0
  fi
  printf '{"loggedIn":false}\\n'
  exit 1
fi
if [ "$1" = "auth" ] && [ "$2" = "login" ]; then
  printf signed_in > ${JSON.stringify(stateFile)}
  exit 0
fi
exec ${JSON.stringify(process.execPath)} ${JSON.stringify(FAKE_CLAUDE)} "$@"
`,
  );
  chmodSync(script, 0o755);
  return script;
}

function writeClaudeCred(home: string, expiresAt: number): void {
  const dir = join(home, ".claude");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "lab-native-access", refreshToken: "lab-native-refresh", expiresAt } }));
}

async function delivered(client: RpcClient, beeId: string, messageId: number, timeoutMs: number): Promise<boolean> {
  try {
    await waitFor(async () => {
      const { messages } = await client.request<MailboxResult>("mailbox", { beeId });
      return messages.find((m) => m.id === messageId)?.deliveredAt != null ? true : null;
    }, "delivered", timeoutMs);
    return true;
  } catch {
    return false;
  }
}

test("apy166.verify429: native claude account at auth_needed recovers via account.verify even when /api/oauth/usage returns 429, releasing held starts", async () => {
  const labRoot = mkdtempSync(join(tmpdir(), "hb-apy166-verify-"));
  const labHome = join(labRoot, "home");
  mkdirSync(labHome, { recursive: true });
  const stateFile = join(labRoot, "auth-state");
  writeFileSync(stateFile, "signed_in");
  writeClaudeCred(labHome, Date.now() + 8 * 3600_000);
  const fakeCli = makeFakeClaudeCli(labRoot, stateFile);
  const { dir, cleanup } = makeDaemonDir({
    agents: { claude: { command: fakeCli, args: ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"], adapter: "claude", env: {} } },
    accounts: { nativeAuthPollMs: 60_000 },
  } as never);
  const stub = await usageStub();
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(dir, {
      env: { HOME: labHome, HIVE_NO_KEYCHAIN: "1", HIVE_CLAUDE_USAGE_URL: `${stub.base}/api/oauth/usage` },
    });
    const client = await daemon.client();
    const imported = await client.request<{ account: { id: string; status: string }; created: boolean }>("account.import", { harness: "claude" });
    assert.equal(imported.created, true);
    assert.equal(imported.account.status, "ok");
    const accountId = imported.account.id;

    const healthyVerify = await client.request<AccountVerifyResult>("account.verify", { id: accountId });
    assert.equal(healthyVerify.account.status, "ok");
    assert.notEqual(healthyVerify.outcome, "auth_needed");
    assert.ok(stub.state.calls >= 1);

    const bee1 = await client.request<SpawnResult>("spawn", { name: "held-1", agent: "claude", cwd: dir, account: accountId });
    const bee2 = await client.request<SpawnResult>("spawn", { name: "held-2", agent: "claude", cwd: dir, account: accountId });
    const m1 = await client.request<SendRpcResult>("send", { beeId: bee1.beeId, body: "boot-1" });
    const m2 = await client.request<SendRpcResult>("send", { beeId: bee2.beeId, body: "boot-2" });
    assert.ok(await delivered(client, bee1.beeId, m1.messageId, 12_000));
    assert.ok(await delivered(client, bee2.beeId, m2.messageId, 12_000));
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee1.beeId })).view.runtimeState === "idle" ? true : null, "bee1 idle", 12_000);
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee2.beeId })).view.runtimeState === "idle" ? true : null, "bee2 idle", 12_000);
    await client.request("stop", { beeId: bee1.beeId });
    await client.request("stop", { beeId: bee2.beeId });
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee1.beeId })).view.runtimeState === "stopped" ? true : null, "bee1 stopped", 12_000);
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee2.beeId })).view.runtimeState === "stopped" ? true : null, "bee2 stopped", 12_000);

    stub.state.status = 401;
    writeFileSync(stateFile, "signed_out");
    await client.request<AccountVerifyResult>("account.verify", { id: accountId });
    assert.equal((await client.request<AccountGetResult>("account.get", { id: accountId })).account.status, "auth_needed");

    stub.state.status = 429;
    const stillOut = await client.request<AccountVerifyResult>("account.verify", { id: accountId });
    assert.equal(stillOut.account.status, "auth_needed");

    const held1 = await client.request<SendRpcResult>("send", { beeId: bee1.beeId, body: "held-msg-1" });
    const held2 = await client.request<SendRpcResult>("send", { beeId: bee2.beeId, body: "held-msg-2" });
    await waitFor(() => /runtime\.start\.held bee=\S+ account=\S+ command=\d+ code=account_auth_needed/.test(readFileSync(join(dir, "hived.log"), "utf8")) ? true : null, "starts held", 10_000);

    writeFileSync(stateFile, "signed_in");
    const restored = await client.request<AccountVerifyResult>("account.verify", { id: accountId });
    assert.equal(restored.account.status, "ok");
    assert.notEqual(restored.outcome, "auth_needed");

    assert.ok(await delivered(client, bee1.beeId, held1.messageId, 15_000));
    assert.ok(await delivered(client, bee2.beeId, held2.messageId, 15_000));
    client.close();
  } finally {
    if (daemon) await daemon.stop();
    await stub.close();
    cleanup();
    rmSync(labRoot, { recursive: true, force: true });
  }
});

test("apy166.scheduled: scheduled native auth polling detects sign-in flip with 429 usage probe and releases held starts", async () => {
  const labRoot = mkdtempSync(join(tmpdir(), "hb-apy166-sched-"));
  const labHome = join(labRoot, "home");
  mkdirSync(labHome, { recursive: true });
  const stateFile = join(labRoot, "auth-state");
  writeFileSync(stateFile, "signed_in");
  writeClaudeCred(labHome, Date.now() + 8 * 3600_000);
  const fakeCli = makeFakeClaudeCli(labRoot, stateFile);
  const { dir, cleanup } = makeDaemonDir({
    agents: { claude: { command: fakeCli, args: ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"], adapter: "claude", env: {} } },
    accounts: { nativeAuthPollMs: 400 },
  } as never);
  const stub = await usageStub();
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(dir, {
      env: { HOME: labHome, HIVE_NO_KEYCHAIN: "1", HIVE_CLAUDE_USAGE_URL: `${stub.base}/api/oauth/usage` },
    });
    const client = await daemon.client();
    const imported = await client.request<{ account: { id: string } }>("account.import", { harness: "claude" });
    const accountId = imported.account.id;

    const bee = await client.request<SpawnResult>("spawn", { name: "auto-held", agent: "claude", cwd: dir, account: accountId });
    const boot = await client.request<SendRpcResult>("send", { beeId: bee.beeId, body: "boot" });
    assert.ok(await delivered(client, bee.beeId, boot.messageId, 12_000));
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).view.runtimeState === "idle" ? true : null, "bee idle", 12_000);
    await client.request("stop", { beeId: bee.beeId });
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).view.runtimeState === "stopped" ? true : null, "bee stopped", 12_000);

    stub.state.status = 401;
    writeFileSync(stateFile, "signed_out");
    await client.request<AccountVerifyResult>("account.verify", { id: accountId });
    assert.equal((await client.request<AccountGetResult>("account.get", { id: accountId })).account.status, "auth_needed");

    stub.state.status = 429;
    const queued = await client.request<SendRpcResult>("send", { beeId: bee.beeId, body: "after-sign-in" });
    await waitFor(() => /runtime\.start\.held bee=\S+ account=\S+ command=\d+ code=account_auth_needed/.test(readFileSync(join(dir, "hived.log"), "utf8")) ? true : null, "start held", 10_000);

    writeFileSync(stateFile, "signed_in");
    await waitFor(async () => (await client.request<AccountGetResult>("account.get", { id: accountId })).account.status === "ok" ? true : null, "account auto-restored", 8_000);
    assert.ok(await delivered(client, bee.beeId, queued.messageId, 15_000));
    client.close();
  } finally {
    if (daemon) await daemon.stop();
    await stub.close();
    cleanup();
    rmSync(labRoot, { recursive: true, force: true });
  }
});

test("apy166.browserLogin: an in-app browser login on a signed-out native account without a credential file reports verified and releases held starts", async () => {
  const labRoot = mkdtempSync(join(tmpdir(), "hb-apy166-login-"));
  const labHome = join(labRoot, "home");
  mkdirSync(labHome, { recursive: true });
  const stateFile = join(labRoot, "auth-state");
  writeFileSync(stateFile, "signed_in");
  writeClaudeCred(labHome, Date.now() + 8 * 3600_000);
  const fakeCli = makeFakeClaudeCli(labRoot, stateFile);
  const { dir, cleanup } = makeDaemonDir({
    agents: { claude: { command: fakeCli, args: ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"], adapter: "claude", env: {}, login: { command: fakeCli, args: ["auth", "login"] } } },
    accounts: { nativeAuthPollMs: 0 },
  } as never);
  const stub = await usageStub();
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(dir, {
      env: { HOME: labHome, HIVE_NO_KEYCHAIN: "1", HIVE_CLAUDE_USAGE_URL: `${stub.base}/api/oauth/usage` },
    });
    const client = await daemon.client();
    const imported = await client.request<{ account: { id: string } }>("account.import", { harness: "claude" });
    const accountId = imported.account.id;

    const bee = await client.request<SpawnResult>("spawn", { name: "auto-held", agent: "claude", cwd: dir, account: accountId });
    const boot = await client.request<SendRpcResult>("send", { beeId: bee.beeId, body: "boot" });
    assert.ok(await delivered(client, bee.beeId, boot.messageId, 12_000));
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).view.runtimeState === "idle" ? true : null, "bee idle", 12_000);
    await client.request("stop", { beeId: bee.beeId });
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).view.runtimeState === "stopped" ? true : null, "bee stopped", 12_000);

    stub.state.status = 401;
    writeFileSync(stateFile, "signed_out");
    rmSync(join(labHome, ".claude", ".credentials.json"));
    await client.request<AccountVerifyResult>("account.verify", { id: accountId });
    assert.equal((await client.request<AccountGetResult>("account.get", { id: accountId })).account.status, "auth_needed");

    stub.state.status = 429;
    const queued = await client.request<SendRpcResult>("send", { beeId: bee.beeId, body: "after-sign-in" });
    await waitFor(() => /runtime\.start\.held bee=\S+ account=\S+ command=\d+ code=account_auth_needed/.test(readFileSync(join(dir, "hived.log"), "utf8")) ? true : null, "start held", 10_000);

    await client.request<AccountLoginStartResult>("account.login.start", { id: accountId, methodId: "claude-browser" });
    await waitFor(async () => (await client.request<AccountGetResult>("account.get", { id: accountId })).account.status === "ok" ? true : null, "account restored by login", 8_000);
    assert.equal((await client.request<AccountGetResult>("account.get", { id: accountId })).account.credentialHealth, "verified");
    assert.ok(await delivered(client, bee.beeId, queued.messageId, 15_000));
    client.close();
  } finally {
    if (daemon) await daemon.stop();
    await stub.close();
    cleanup();
    rmSync(labRoot, { recursive: true, force: true });
  }
});

test("apy166.importAndTurn: account.import restores existing auth_needed native account and a working turn clears auth_needed + releases held starts", async () => {
  const labRoot = mkdtempSync(join(tmpdir(), "hb-apy166-adopt-"));
  const labHome = join(labRoot, "home");
  mkdirSync(labHome, { recursive: true });
  const stateFile = join(labRoot, "auth-state");
  writeFileSync(stateFile, "signed_in");
  writeClaudeCred(labHome, Date.now() + 8 * 3600_000);
  const fakeCli = makeFakeClaudeCli(labRoot, stateFile);
  const { dir, cleanup } = makeDaemonDir({
    agents: { claude: { command: fakeCli, args: ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"], adapter: "claude", env: {} } },
    accounts: { nativeAuthPollMs: 60_000 },
  } as never);
  const stub = await usageStub();
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(dir, {
      env: { HOME: labHome, HIVE_NO_KEYCHAIN: "1", HIVE_CLAUDE_USAGE_URL: `${stub.base}/api/oauth/usage` },
    });
    const client = await daemon.client();
    const imported = await client.request<{ account: { id: string } }>("account.import", { harness: "claude" });
    const accountId = imported.account.id;

    const bee1 = await client.request<SpawnResult>("spawn", { name: "adopt-held", agent: "claude", cwd: dir, account: accountId });
    const boot = await client.request<SendRpcResult>("send", { beeId: bee1.beeId, body: "boot" });
    assert.ok(await delivered(client, bee1.beeId, boot.messageId, 12_000));
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee1.beeId })).view.runtimeState === "idle" ? true : null, "bee1 idle", 12_000);
    await client.request("stop", { beeId: bee1.beeId });
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee1.beeId })).view.runtimeState === "stopped" ? true : null, "bee1 stopped", 12_000);

    stub.state.status = 401;
    writeFileSync(stateFile, "signed_out");
    await client.request<AccountVerifyResult>("account.verify", { id: accountId });
    assert.equal((await client.request<AccountGetResult>("account.get", { id: accountId })).account.status, "auth_needed");

    stub.state.status = 429;
    const heldMsg = await client.request<SendRpcResult>("send", { beeId: bee1.beeId, body: "held-for-adopt" });
    await waitFor(() => /runtime\.start\.held bee=\S+ account=\S+ command=\d+ code=account_auth_needed/.test(readFileSync(join(dir, "hived.log"), "utf8")) ? true : null, "start held", 10_000);

    writeFileSync(stateFile, "signed_in");
    const adopted = await client.request<{ account: { id: string; status: string }; created: boolean }>("account.import", { harness: "claude" });
    assert.equal(adopted.created, false);
    assert.equal(adopted.account.status, "ok");
    assert.ok(await delivered(client, bee1.beeId, heldMsg.messageId, 15_000));
    client.close();
  } finally {
    if (daemon) await daemon.stop();
    await stub.close();
    cleanup();
    rmSync(labRoot, { recursive: true, force: true });
  }
});

test("apy166.workingTurn: a session completing an authenticated turn on an auth_needed account clears auth_needed and releases held starts", async () => {
  const labRoot = mkdtempSync(join(tmpdir(), "hb-apy166-turn-"));
  const labHome = join(labRoot, "home");
  mkdirSync(labHome, { recursive: true });
  const stateFile = join(labRoot, "auth-state");
  writeFileSync(stateFile, "signed_in");
  writeClaudeCred(labHome, Date.now() + 8 * 3600_000);
  const fakeCli = makeFakeClaudeCli(labRoot, stateFile);
  const { dir, cleanup } = makeDaemonDir({
    agents: { claude: { command: fakeCli, args: ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"], adapter: "claude", env: {} } },
    accounts: { nativeAuthPollMs: 60_000 },
  } as never);
  const stub = await usageStub();
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(dir, {
      env: { HOME: labHome, HIVE_NO_KEYCHAIN: "1", HIVE_CLAUDE_USAGE_URL: `${stub.base}/api/oauth/usage` },
    });
    const client = await daemon.client();
    const imported = await client.request<{ account: { id: string } }>("account.import", { harness: "claude" });
    const accountId = imported.account.id;

    const beeRunning = await client.request<SpawnResult>("spawn", { name: "running-bee", agent: "claude", cwd: dir, account: accountId });
    const beeHeld = await client.request<SpawnResult>("spawn", { name: "held-bee", agent: "claude", cwd: dir, account: accountId });
    const boot1 = await client.request<SendRpcResult>("send", { beeId: beeRunning.beeId, body: "boot-1" });
    const boot2 = await client.request<SendRpcResult>("send", { beeId: beeHeld.beeId, body: "boot-2" });
    assert.ok(await delivered(client, beeRunning.beeId, boot1.messageId, 12_000));
    assert.ok(await delivered(client, beeHeld.beeId, boot2.messageId, 12_000));
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: beeRunning.beeId })).view.runtimeState === "idle" ? true : null, "running idle", 12_000);
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: beeHeld.beeId })).view.runtimeState === "idle" ? true : null, "held idle", 12_000);
    await client.request("stop", { beeId: beeHeld.beeId });
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: beeHeld.beeId })).view.runtimeState === "stopped" ? true : null, "held stopped", 12_000);

    stub.state.status = 401;
    writeFileSync(stateFile, "signed_out");
    await client.request<AccountVerifyResult>("account.verify", { id: accountId });
    assert.equal((await client.request<AccountGetResult>("account.get", { id: accountId })).account.status, "auth_needed");

    stub.state.status = 429;
    const heldMsg = await client.request<SendRpcResult>("send", { beeId: beeHeld.beeId, body: "wait-for-turn" });
    await waitFor(() => /runtime\.start\.held bee=\S+ account=\S+ command=\d+ code=account_auth_needed/.test(readFileSync(join(dir, "hived.log"), "utf8")) ? true : null, "start held", 10_000);

    const okTurn = await client.request<SendRpcResult>("send", { beeId: beeRunning.beeId, body: "working-turn" });
    assert.ok(await delivered(client, beeRunning.beeId, okTurn.messageId, 12_000));
    await waitFor(async () => (await client.request<AccountGetResult>("account.get", { id: accountId })).account.status === "ok" ? true : null, "account cleared by turn", 12_000);
    assert.ok(await delivered(client, beeHeld.beeId, heldMsg.messageId, 15_000));
    client.close();
  } finally {
    if (daemon) await daemon.stop();
    await stub.close();
    cleanup();
    rmSync(labRoot, { recursive: true, force: true });
  }
});

test("apy166.noStorm401: nativeAuthPollTick does not loop usage fetches when CLI stays signed in while usage returns 401", async () => {
  const labRoot = mkdtempSync(join(tmpdir(), "hb-apy166-401-"));
  const labHome = join(labRoot, "home");
  mkdirSync(labHome, { recursive: true });
  const stateFile = join(labRoot, "auth-state");
  writeFileSync(stateFile, "signed_in");
  writeClaudeCred(labHome, Date.now() + 8 * 3600_000);
  const fakeCli = makeFakeClaudeCli(labRoot, stateFile);
  const { dir, cleanup } = makeDaemonDir({
    agents: { claude: { command: fakeCli, args: ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"], adapter: "claude", env: {} } },
    accounts: { nativeAuthPollMs: 200 },
  } as never);
  const stub = await usageStub();
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(dir, {
      env: { HOME: labHome, HIVE_NO_KEYCHAIN: "1", HIVE_CLAUDE_USAGE_URL: `${stub.base}/api/oauth/usage` },
    });
    const client = await daemon.client();
    const imported = await client.request<{ account: { id: string } }>("account.import", { harness: "claude" });
    const accountId = imported.account.id;

    stub.state.status = 401;
    await client.request<AccountVerifyResult>("account.verify", { id: accountId });
    assert.equal((await client.request<AccountGetResult>("account.get", { id: accountId })).account.status, "auth_needed");
    const callsAfterVerify = stub.state.calls;

    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.equal(stub.state.calls, callsAfterVerify);
    assert.equal((await client.request<AccountGetResult>("account.get", { id: accountId })).account.status, "auth_needed");
    client.close();
  } finally {
    if (daemon) await daemon.stop();
    await stub.close();
    cleanup();
    rmSync(labRoot, { recursive: true, force: true });
  }
});

test("apy166.noFlap429: revoked native token under 429 does not flap ok via verify or import until CLI state changes or usage recovers", async () => {
  const labRoot = mkdtempSync(join(tmpdir(), "hb-apy166-flap-"));
  const labHome = join(labRoot, "home");
  mkdirSync(labHome, { recursive: true });
  const stateFile = join(labRoot, "auth-state");
  writeFileSync(stateFile, "signed_in");
  writeClaudeCred(labHome, Date.now() + 8 * 3600_000);
  const fakeCli = makeFakeClaudeCli(labRoot, stateFile);
  const { dir, cleanup } = makeDaemonDir({
    agents: { claude: { command: fakeCli, args: ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"], adapter: "claude", env: {} } },
    accounts: { nativeAuthPollMs: 250 },
  } as never);
  const stub = await usageStub();
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(dir, {
      env: { HOME: labHome, HIVE_NO_KEYCHAIN: "1", HIVE_CLAUDE_USAGE_URL: `${stub.base}/api/oauth/usage` },
    });
    const client = await daemon.client();
    const imported = await client.request<{ account: { id: string } }>("account.import", { harness: "claude" });
    const accountId = imported.account.id;

    stub.state.status = 401;
    await client.request<AccountVerifyResult>("account.verify", { id: accountId });
    assert.equal((await client.request<AccountGetResult>("account.get", { id: accountId })).account.status, "auth_needed");

    stub.state.status = 429;
    const stillBadVerify = await client.request<AccountVerifyResult>("account.verify", { id: accountId });
    assert.equal(stillBadVerify.account.status, "auth_needed");
    const stillBadImport = await client.request<{ account: { status: string } }>("account.import", { harness: "claude" });
    assert.equal(stillBadImport.account.status, "auth_needed");

    writeFileSync(stateFile, "signed_out");
    await client.request<AccountVerifyResult>("account.verify", { id: accountId });
    writeFileSync(stateFile, "signed_in");
    await waitFor(async () => (await client.request<AccountGetResult>("account.get", { id: accountId })).account.status === "ok" ? true : null, "recovers after signed_out -> signed_in flip", 8_000);
    client.close();
  } finally {
    if (daemon) await daemon.stop();
    await stub.close();
    cleanup();
    rmSync(labRoot, { recursive: true, force: true });
  }
});

test("apy166.testGuard: under test, nativeSubscription never executes bare claude CLI and makeDaemonDir disables nativeAuthPollMs", async () => {
  const { nativeSubscription } = await import("../src/nativeSubscription.ts");
  const labRoot = mkdtempSync(join(tmpdir(), "hb-apy166-guard-"));
  const labHome = join(labRoot, "home");
  const binDir = join(labRoot, "bin");
  const sentinel = join(labRoot, "ran");
  mkdirSync(join(labHome, ".claude"), { recursive: true });
  mkdirSync(binDir, { recursive: true });
  const fakeBare = join(binDir, "claude");
  writeFileSync(fakeBare, `#!/bin/sh\necho ran >> "${sentinel}"\necho '{"loggedIn":true,"authMethod":"claude.ai"}'\n`);
  chmodSync(fakeBare, 0o755);
  const prevPath = process.env.PATH;
  const { dir, cleanup } = makeDaemonDir();
  try {
    const cfg = JSON.parse(readFileSync(join(dir, "config.json"), "utf8")) as { accounts?: { nativeAuthPollMs?: number } };
    assert.equal(cfg.accounts?.nativeAuthPollMs, 0);
    process.env.PATH = `${binDir}:${prevPath ?? ""}`;
    const res = await nativeSubscription("claude", join(labHome, ".claude"), false, Date.now(), labHome, "claude", true);
    assert.equal(res, null);
    assert.equal(existsSync(sentinel), false);
  } finally {
    process.env.PATH = prevPath;
    cleanup();
    rmSync(labRoot, { recursive: true, force: true });
  }
});
