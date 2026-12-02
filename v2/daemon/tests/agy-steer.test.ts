import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BUILTIN_AGENTS } from "../src/config.ts";
import { createTranscriptProjector } from "../../adapters/src/transcripts.ts";
import type { TranscriptProjectedEvent } from "../../adapters/src/transcript.ts";
import type { ListResult, SendRpcResult, SpawnResult, ViewResult } from "../src/protocol.ts";
import { makeDaemonDir, startDaemon, waitFor, type DaemonHandle } from "./helpers.ts";

const STUB = fileURLToPath(new URL("./fixtures/agy-acp-stub.mjs", import.meta.url));

function wrapper(dir: string): string {
  const path = join(dir, "agy");
  writeFileSync(path, `#!/bin/sh\nexec "${process.execPath}" "${STUB}" "$@"\n`);
  chmodSync(path, 0o755);
  return path;
}

function stubLog(path: string): Array<Record<string, unknown>> {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);
}

function project(logPath: string): TranscriptProjectedEvent[] {
  const projector = createTranscriptProjector("agy");
  const events = readFileSync(logPath, "utf8").split("\n").filter(Boolean).flatMap((line) => projector.pushLine(line));
  return [...events, ...projector.flush()];
}

test("a live agy bee takes next mail inside its running turn, holds mail back during a cancel, and re-sends a steer agy refused", { timeout: 180_000 }, async () => {
  const { dir, cleanup } = makeDaemonDir();
  const log = join(dir, "agy-stub.ndjson");
  const agents = { agy: { ...BUILTIN_AGENTS.agy!, command: wrapper(dir), env: { AGY_CLI_DISABLE_AUTO_UPDATE: "1", AGY_STUB_LOG: log, AGY_STUB_CANCEL_MS: "700", AGY_STUB_PERMISSION_MS: "1500" } } };
  const config = JSON.parse(readFileSync(join(dir, "config.json"), "utf8")) as { agents?: Record<string, unknown> };
  writeFileSync(join(dir, "config.json"), JSON.stringify({ ...config, agents: { ...config.agents, ...agents } }));
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(dir, { env: { HIVE_GATEWAYS_DISABLE: "1" } });
    const client = await daemon.client();
    const view = async (beeId: string) => client.request<ViewResult>("view", { beeId });
    const added = await client.request<{ account: { id: string; homePath: string } }>("account.add", { harness: "agy", label: "stub-signin" });
    mkdirSync(join(added.account.homePath, ".gemini", "antigravity-cli"), { recursive: true });
    writeFileSync(join(added.account.homePath, ".gemini", "antigravity-cli", "honeybee-auth.json"), JSON.stringify({ method: "oauth-personal" }));
    writeFileSync(join(added.account.homePath, ".gemini", "antigravity-cli", "antigravity-oauth-token"), JSON.stringify({ access_token: "fake-access", refresh_token: "fake-refresh", expiry: new Date(Date.now() + 3_600_000).toISOString() }));
    await client.request("account.capture", { id: added.account.id });
    const { beeId } = await client.request<SpawnResult>("spawn", { name: "agy-steer", agent: "agy", cwd: dir, account: added.account.id, args: ["--dangerously-skip-permissions", "acp"] });
    const idle = async (what: string) => waitFor(async () => (await view(beeId)).view.runtimeState === "idle" ? true : null, what, 60_000);
    await idle("agy ACP booted to idle");
    const logPath = (await view(beeId)).bee?.sessionLogPath;
    assert.ok(logPath, "session log path");
    const daemonLog = () => readFileSync(join(dir, "hived.log"), "utf8");
    const turnEnds = () => daemonLog().split(`obs.turn_ended bee=${beeId} `).length - 1;
    const delivered = (messageId: number) => daemonLog().includes(`deliver bee=${beeId} msg=${messageId} `);
    const prompts = (text: string) => stubLog(log).filter((m) => m.method === "session/prompt" && JSON.stringify(m.params).includes(text));
    const toolTitles = () => project(logPath).flatMap((event) => event.kind === "tool_call" ? [event.name] : []);
    const assistantTexts = () => project(logPath).flatMap((event) => event.kind === "message" && event.role === "assistant" ? [event.text] : []);
    const send = async (body: string, urgency: "now" | "next" = "next") => (await client.request<SendRpcResult>("send", { beeId, body, urgency })).messageId;

    const endsAtStart = turnEnds();
    await send("WAIT-FOR-STEER long task");
    await waitFor(async () => (await view(beeId)).view.working && toolTitles().includes("sleep 600") ? true : null, "agy is inside a tool call of a long turn", 30_000);
    const steerId = await send("first steer KEEP-WORKING");
    await waitFor(() => delivered(steerId) && prompts("first steer").length === 1 ? true : null, "the next message is written to agy while the turn runs", 30_000);
    await waitFor(() => toolTitles().includes("echo steer-received") ? true : null, "agy acts on the steer inside the same turn", 30_000);
    assert.ok(stubLog(log).some((m) => m.steered === 1000 + steerId), "agy took the message as a steer and answered the first prompt early");
    assert.equal((await view(beeId)).view.runtimeState, "running", "the first prompt's early reply does not end the turn");
    assert.equal(turnEnds(), endsAtStart, "no turn end was observed at the steer");

    const secondId = await send("second steer, wrap up");
    await waitFor(() => delivered(secondId) ? true : null, "a second next message also lands in the running turn", 30_000);
    await idle("the steered turn ended once agy answered the last steer");
    assert.equal(turnEnds(), endsAtStart + 1, "three prompts, one turn");
    assert.ok(assistantTexts().some((text) => text.includes("steered:") && text.includes("second steer, wrap up")));
    assert.equal(stubLog(log).some((m) => "refused" in m), false);
    const steered = project(logPath);
    assert.deepEqual(steered.flatMap((event) => event.kind === "turn_start" || event.kind === "turn_end" ? [event.kind] : []), ["turn_start", "turn_end"], "the transcript shows one turn");
    assert.equal(steered.filter((event) => event.kind === "message" && event.role === "user").length, 3, "each message is shown once");
    const row = async () => (await client.request<ListResult>("list", {})).views.find((entry) => entry.bee?.id === beeId)?.bee;
    await waitFor(async () => (await row())?.turns === 1 ? true : null, "the bee row counts the steered turn once", 60_000);
    assert.deepEqual((await row())?.tokens, { input: 500, output: 50, cacheRead: 200, cacheWrite: 0 }, "the usage of every prompt of the turn is counted");

    await send("WAIT-FOR-CANCEL");
    await waitFor(async () => (await view(beeId)).view.working && assistantTexts().includes("working") ? true : null, "agy is inside the turn to interrupt", 30_000);
    const urgentId = await send("urgent redirect", "now");
    await waitFor(() => delivered(urgentId) ? true : null, "the now message is delivered after the cancelled turn", 30_000);
    await waitFor(() => assistantTexts().some((text) => text.includes("urgent redirect")) ? true : null, "agy answered the now message", 30_000);
    await idle("the turn of the now message ended");
    const afterCancel = stubLog(log);
    const cancelAt = afterCancel.findIndex((m) => m.method === "session/cancel");
    const urgentAt = afterCancel.findIndex((m) => m.method === "session/prompt" && JSON.stringify(m.params).includes("urgent redirect"));
    assert.ok(cancelAt >= 0 && urgentAt > cancelAt, "now interrupts first, then delivers");
    assert.equal(afterCancel.some((m) => "refused" in m), false, "nothing was written into the cancel, so agy refused nothing");
    assert.equal(prompts("urgent redirect").length, 1);

    await send("SLOW-PERMISSION");
    await waitFor(async () => (await view(beeId)).view.working && toolTitles().includes("echo slow") ? true : null, "agy waits on a permission inside its turn", 30_000);
    const heldId = await send("after the permission");
    await waitFor(() => stubLog(log).some((m) => m.refused === 1000 + heldId) ? true : null, "agy refused the steer while the permission was unanswered", 30_000);
    assert.equal((await view(beeId)).view.runtimeState, "running", "the refusal does not end the turn");
    await waitFor(() => prompts("after the permission").length === 2 ? true : null, "the refused steer is written again when the running prompt answers", 30_000);
    await waitFor(() => assistantTexts().some((text) => text.includes("after the permission")) ? true : null, "agy answered the re-sent message", 30_000);
    await idle("the re-sent message's turn ended");
    assert.equal(prompts("after the permission").length, 2, "written exactly twice: refused once, then taken");
    const texts = project(logPath).flatMap((event) => event.kind === "message" ? [`${event.role}:${event.text}`] : []);
    assert.equal(texts.filter((text) => text.startsWith("user:") && text.includes("after the permission")).length, 1, "the re-sent message is shown once");
    assert.equal(texts.some((text) => text.startsWith("system:agy error")), false, "a refused steer is not an agy error");
    assert.equal(texts.filter((text) => text.startsWith("system:agy did not take this message")).length, 1);
    client.close();
  } finally {
    await daemon?.stop();
    cleanup();
  }
});
