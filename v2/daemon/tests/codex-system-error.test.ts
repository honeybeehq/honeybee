import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeDaemonDir, startDaemon, waitFor } from "./helpers.ts";
import { RpcClient } from "../../cli/src/client.ts";
import type { MailboxResult, SendRpcResult, SpawnResult, ViewResult } from "../src/protocol.ts";

const fakeCodex = new URL("../../driver-hsr/test-agent/fake-codex.mjs", import.meta.url).pathname;

test("codex systemError stops the broken generation with turnStop detail and recovers on the next mail", { timeout: 60_000 }, async (t) => {
  const root = mkdtempSync(join(tmpdir(), "hb-codex-syserr-"));
  const codexHome = join(root, "codex-home");
  mkdirSync(codexHome, { recursive: true });
  const rpcLog = join(root, "rpc.jsonl");
  const rig = makeDaemonDir({
    agents: {
      codex: {
        command: process.execPath,
        args: [fakeCodex],
        adapter: "codex",
        env: { CODEX_HOME: codexHome, FAKE_CODEX_RPC_LOG: rpcLog },
      },
    },
  });
  const daemon = await startDaemon(rig.dir, { env: { HIVE_STORE_ROOT: root } });
  const client = await RpcClient.connect(daemon.socketPath, 5_000, undefined, { capabilities: ["mail.delivery.confirmation.v1"] });
  t.after(async () => {
    client.close();
    await daemon.stop();
    rig.cleanup();
    rmSync(root, { recursive: true, force: true });
  });

  const bee = await client.request<SpawnResult>("spawn", { name: "lead", agent: "codex", cwd: root });
  const booted = await waitFor(async () => {
    const view = await client.request<ViewResult>("view", { beeId: bee.beeId });
    return view.runtime?.state === "idle" && view.bee?.providerSessionId ? view : null;
  }, "initial codex runtime idle", 20_000);
  const threadId = booted.bee!.providerSessionId!;

  await client.request<SendRpcResult>("send", { beeId: bee.beeId, body: "@systemError" });
  const stopped = await waitFor(async () => {
    const view = await client.request<ViewResult>("view", { beeId: bee.beeId });
    return view.view.runtimeState === "stopped" && view.view.turnStop ? view : null;
  }, "runtime stops after codex systemError", 8_000);

  assert.equal(stopped.view.working, false);
  assert.equal(stopped.view.runtimeState, "stopped");
  assert.equal(stopped.view.exitCause, "stopped_by_system");
  assert.equal(stopped.view.turnStop?.reason, "provider_error");
  assert.equal(stopped.view.turnStop?.stopReason, "systemError");
  assert.match(stopped.view.turnStop?.detail ?? "", /Bad Request/);

  const next = await client.request<SendRpcResult>("send", { beeId: bee.beeId, body: "fresh turn after systemError" });
  const recovered = await waitFor(async () => {
    const box = await client.request<MailboxResult>("mailbox", { beeId: bee.beeId });
    const delivered = box.messages.find((m) => m.id === next.messageId)?.deliveredAt != null;
    if (!delivered) return null;
    const view = await client.request<ViewResult>("view", { beeId: bee.beeId });
    const turn = view.bee?.lastTurnTrigger;
    if (turn?.generation !== 2 || turn.messageId !== next.messageId || turn.endedAt === null) return null;
    return view.view.generation === 2 && view.view.runtimeState === "idle" ? view : null;
  }, "next mail starts and completes a fresh turn on recovered generation", 20_000);

  assert.equal(recovered.view.working, false);
  assert.equal(recovered.view.turnStop, undefined);
  assert.equal(recovered.view.deliveryConfirmations, undefined);
  const calls = readFileSync(rpcLog, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { method: string; params: Record<string, unknown> });
  assert.ok(calls.some((call) => call.method === "thread/resume" && call.params?.threadId === threadId));
});

test("codex systemError followed by refused turn/start holds mail with named reason refused, never unknown", { timeout: 60_000 }, async (t) => {
  const root = mkdtempSync(join(tmpdir(), "hb-codex-syserr-refuse-"));
  const codexHome = join(root, "codex-home");
  mkdirSync(codexHome, { recursive: true });
  const refuseMarker = join(root, "refuse-after-error");
  const rig = makeDaemonDir({
    agents: {
      codex: {
        command: process.execPath,
        args: [fakeCodex],
        adapter: "codex",
        env: { CODEX_HOME: codexHome, FAKE_CODEX_REFUSE_MARKER: refuseMarker },
      },
    },
  });
  const daemon = await startDaemon(rig.dir, { env: { HIVE_STORE_ROOT: root } });
  const client = await RpcClient.connect(daemon.socketPath, 5_000, undefined, { capabilities: ["mail.delivery.confirmation.v1"] });
  t.after(async () => {
    client.close();
    await daemon.stop();
    rig.cleanup();
    rmSync(root, { recursive: true, force: true });
  });

  const bee = await client.request<SpawnResult>("spawn", { name: "lead-refuse", agent: "codex", cwd: root });
  await waitFor(async () => {
    const view = await client.request<ViewResult>("view", { beeId: bee.beeId });
    return view.runtime?.state === "idle" && view.bee?.providerSessionId ? view : null;
  }, "initial codex runtime idle", 20_000);

  await client.request<SendRpcResult>("send", { beeId: bee.beeId, body: "@systemError @systemErrorRefuse" });
  await waitFor(async () => {
    const view = await client.request<ViewResult>("view", { beeId: bee.beeId });
    return view.view.runtimeState === "stopped" ? view : null;
  }, "broken runtime stops after systemError", 8_000);

  const next = await client.request<SendRpcResult>("send", { beeId: bee.beeId, body: "mail while thread still refuses" });
  let lastView: ViewResult | null = null;
  const held = await waitFor(async () => {
    const view = await client.request<ViewResult>("view", { beeId: bee.beeId });
    lastView = view;
    const confirmation = view.view.deliveryConfirmations?.find((row) => row.messageId === next.messageId && row.state === "held");
    return confirmation && !view.view.working ? { view, confirmation } : null;
  }, "next mail held with named refusal reason", 5_000).catch((err) => {
    throw new Error(`${err instanceof Error ? err.message : String(err)} lastView=${JSON.stringify(lastView?.view)}`);
  });

  assert.equal(held.view.view.working, false);
  assert.equal(held.confirmation.reason, "refused");
  assert.notEqual(held.confirmation.reason, "unknown");
});
