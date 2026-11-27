import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AccountGetResult, MailboxResult, SendRpcResult, SpawnResult, ViewResult } from "../src/protocol.ts";
import type { RpcClient } from "../../cli/src/client.ts";
import { makeDaemonDir, startDaemon, waitFor, type DaemonHandle } from "./helpers.ts";

const here = dirname(fileURLToPath(import.meta.url));
const FAKE_CLAUDE = join(here, "..", "..", "driver-hsr", "test-agent", "fake-claude.mjs");

async function providerStub() {
  const state = { acceptRefresh: true, refreshes: 0 };
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => { body += chunk.toString(); });
    request.on("end", () => {
      if (request.url?.startsWith("/v1/oauth/token")) {
        state.refreshes += 1;
        if (!state.acceptRefresh) {
          response.writeHead(400, { "Content-Type": "application/json" });
          response.end(JSON.stringify({ error: "invalid_grant", error_description: "Refresh token not found or invalid" }));
          return;
        }
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ access_token: `stub-access-${state.refreshes}`, refresh_token: `stub-refresh-${state.refreshes}`, expires_in: 8 * 3600 }));
        return;
      }
      if (request.url?.startsWith("/api/oauth/usage")) {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ five_hour: { utilization: 1 }, seven_day: { utilization: 2 } }));
        return;
      }
      response.writeHead(404);
      response.end();
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${port}`, state, close: () => new Promise<void>(resolve => server.close(() => resolve())) };
}

function writeChain(dir: string, id: string, chain: string): void {
  for (const target of [join(dir, "vault", "claude", id), join(dir, "homes", id)]) {
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, ".credentials.json"), chain);
  }
}

async function delivered(client: RpcClient, beeId: string, messageId: number, timeoutMs: number): Promise<boolean> {
  try {
    await waitFor(async () => {
      const { messages } = await client.request<MailboxResult>("mailbox", { beeId });
      return messages.find(m => m.id === messageId)?.deliveredAt != null ? true : null;
    }, "delivered", timeoutMs);
    return true;
  } catch {
    return false;
  }
}

test("hon49.hold: a start held as account_auth_needed schedules credential verification at once instead of waiting for the limits sweep, and releases when the account authenticates", async () => {
  const { dir, cleanup } = makeDaemonDir({
    agents: { claude: { command: process.execPath, args: [FAKE_CLAUDE, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"], adapter: "claude", env: {} } },
  } as never);
  const stub = await providerStub();
  let daemon: DaemonHandle | null = null;
  try {
    writeChain(dir, "claude-a", JSON.stringify({ claudeAiOauth: { accessToken: "lab-access", refreshToken: "lab-refresh", expiresAt: Date.now() + 8 * 3600_000 } }));
    daemon = await startDaemon(dir, { env: { HIVE_CLAUDE_OAUTH_TOKEN_URL: `${stub.base}/v1/oauth/token`, HIVE_CLAUDE_USAGE_URL: `${stub.base}/api/oauth/usage`, HIVE_CLAUDE_PROFILE_URL: `${stub.base}/api/oauth/profile` } });
    const client = await daemon.client();
    await client.request("account.add", { harness: "claude", label: "a", importExisting: true });
    const bee = await client.request<SpawnResult>("spawn", { name: "held", agent: "claude", cwd: dir, account: "claude-a" });
    const first = await client.request<SendRpcResult>("send", { beeId: bee.beeId, body: "hello" });
    assert.ok(await delivered(client, bee.beeId, first.messageId, 12_000), "first message delivered");
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).view.runtimeState === "idle" ? true : null, "idle", 12_000);
    await client.request("stop", { beeId: bee.beeId });
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).view.runtimeState === "stopped" ? true : null, "stopped", 12_000);

    writeChain(dir, "claude-a", JSON.stringify({ claudeAiOauth: { accessToken: "lab-access", refreshToken: "lab-refresh", expiresAt: Date.now() - 1 } }));
    stub.state.acceptRefresh = false;
    await client.request("account.verify", { id: "claude-a" });
    assert.equal((await client.request<AccountGetResult>("account.get", { id: "claude-a" })).account.status, "auth_needed", "the rejected refresh holds the account");

    stub.state.acceptRefresh = true;
    const queued = await client.request<SendRpcResult>("send", { beeId: bee.beeId, body: "while held" });
    await waitFor(() => /runtime\.start\.held bee=\S+ account=claude-a command=\d+ code=account_auth_needed/.test(readFileSync(join(dir, "hived.log"), "utf8")) ? true : null, "hold logged");
    assert.ok(await delivered(client, bee.beeId, queued.messageId, 15_000), "the held start is released by its own verification, not a later sweep");
    const log = readFileSync(join(dir, "hived.log"), "utf8");
    assert.match(log, /runtime\.start\.verify account=claude-a attempt=1 /);
    assert.match(log, /runtime\.start\.released bee=\S+ account=claude-a/);
    assert.equal((await client.request<AccountGetResult>("account.get", { id: "claude-a" })).account.status, "ok");
    for (const secret of ["lab-access", "lab-refresh", "stub-access-", "stub-refresh-"]) assert.ok(!log.includes(secret) && !daemon.output().includes(secret), `no token value in daemon output (${secret})`);
    client.close();
  } finally {
    if (daemon) await daemon.stop();
    await stub.close();
    cleanup();
  }
});
