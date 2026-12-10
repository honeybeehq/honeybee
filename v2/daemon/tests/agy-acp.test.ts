import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { composeSpawn } from "../src/daemon.ts";
import { BUILTIN_AGENTS } from "../src/config.ts";
import { createTranscriptProjector } from "../../adapters/src/transcripts.ts";
import type { TranscriptProjectedEvent } from "../../adapters/src/transcript.ts";
import type { CommandRow } from "../../core/src/index.ts";
import type { AuditTailResult, DeployInfoResult, InterruptResult, ListResult, SpawnResult, ViewResult } from "../src/protocol.ts";
import { makeDaemonDir, startDaemon, waitFor, type DaemonHandle } from "./helpers.ts";

const STUB = fileURLToPath(new URL("./fixtures/agy-acp-stub.mjs", import.meta.url));

function firstRequest(signals: ReturnType<NonNullable<ReturnType<typeof composeSpawn>["adapter"]>["parseLine"]>): Record<string, unknown> {
  const respond = signals.find((signal) => signal.kind === "respond");
  if (respond?.kind !== "respond") assert.fail(`expected a request, got ${JSON.stringify(signals)}`);
  return JSON.parse(respond.lines[0]!) as Record<string, unknown>;
}

test("agy always runs over ACP, with or without the acp subcommand in the bee's args", () => {
  const spec = BUILTIN_AGENTS.agy!;
  assert.deepEqual(spec.args, ["acp"]);
  const plain = composeSpawn(spec, "agy", { cwd: "/tmp", args: ["--model", "gemini-4-neon"], providerSessionId: "conv-1" });
  assert.deepEqual(plain.args, ["acp"]);
  assert.equal(JSON.parse(plain.adapter!.bootLines()[0]!).method, "initialize");

  const acp = composeSpawn(spec, "agy", { cwd: "/work", args: ["--dangerously-skip-permissions", "acp", "--model", "gemini-4-neon", "--effort", "xhigh", "--add-dir", "/extra"], providerSessionId: null });
  assert.deepEqual(acp.args, ["acp", "--add-dir", "/extra"], "print plumbing and lifted flags never reach agy acp");
  assert.equal(acp.model, "gemini-4-neon");
  assert.equal(JSON.parse(acp.adapter!.bootLines()[0]!).method, "initialize");
  assert.equal(spec.env?.AGY_CLI_DISABLE_AUTO_UPDATE, "true", "the ACP path inherits the agent spec env");
});

test("an agy ACP bee answers permissions from its args, never from the old print-mode plumbing", () => {
  const spec = BUILTIN_AGENTS.agy!;
  assert.equal(spec.args?.includes("--dangerously-skip-permissions"), false);
  const answer = (args: string[], agent = spec) => {
    const { adapter } = composeSpawn(agent, "agy", { cwd: "/work", args, providerSessionId: null });
    const reply = firstRequest(adapter!.parseLine(JSON.stringify({ jsonrpc: "2.0", id: "1", method: "session/request_permission", params: { options: [{ optionId: "allow", kind: "allow_once" }, { optionId: "deny", kind: "reject_once" }] } })));
    return ((reply.result as Record<string, unknown>).outcome as Record<string, unknown>).optionId;
  };
  assert.equal(answer(["acp", "--model", "gemini-4-argon-high"]), "deny");
  assert.equal(answer(["--dangerously-skip-permissions", "acp"]), "allow");
  assert.equal(answer([], { ...spec, defaultArgs: ["acp", "--dangerously-skip-permissions"] }), "allow", "a node default applies to every bee");
  assert.equal(answer([], { command: "agy", args: ["acp", "--dangerously-skip-permissions"], adapter: "agy" }), "allow", "an ACP agent spec's own flag counts");
});

test("agy ACP resumes with session/resume and authenticates only when the spawn names a method", () => {
  const spec = BUILTIN_AGENTS.agy!;
  const resumed = composeSpawn(spec, "agy", { cwd: "/work", args: ["acp"], providerSessionId: "saved" }, [], null, {});
  assert.deepEqual(resumed.args, ["acp"], "the print-mode --conversation resume flag is dropped");
  const setup = firstRequest(resumed.adapter!.parseLine(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { agentCapabilities: { sessionCapabilities: { resume: {} } } } })));
  assert.equal(setup.method, "session/resume");
  assert.deepEqual(setup.params, { cwd: "/work", mcpServers: [], sessionId: "saved" });

  const keyed = composeSpawn(spec, "agy", { cwd: "/work", args: ["acp"], providerSessionId: null }, [], null, { HIVE_AGY_AUTH_METHOD: "gemini-api-key" });
  const auth = firstRequest(keyed.adapter!.parseLine(JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} })));
  assert.deepEqual([auth.method, auth.params], ["authenticate", { methodId: "gemini-api-key" }]);
  const denied = keyed.adapter!.parseLine(JSON.stringify({ jsonrpc: "2.0", id: 2, error: { code: -32602, message: "GEMINI_API_KEY is not set" } }));
  assert.ok(denied.some((signal) => signal.kind === "flag" && signal.flag === "auth_needed" && signal.action === "set"));
});

test("agy lifts --append-system-prompt off its argv and appends the placement note after it, only when initialize advertises it", () => {
  const spec = BUILTIN_AGENTS.agy!;
  const advertised = { jsonrpc: "2.0", id: 1, result: { agentCapabilities: { sessionCapabilities: { resume: {} }, _meta: { antigravity: { tier: true, systemPrompt: { append: true } } } } } };
  const setupOf = (composed: ReturnType<typeof composeSpawn>, init: unknown) => firstRequest(composed.adapter!.parseLine(JSON.stringify(init)));
  const both = composeSpawn(spec, "agy", { cwd: "/work", args: ["acp", "--append-system-prompt", "ROLE one", "--append-system-prompt=ROLE two"], providerSessionId: null }, [], "You moved to /cell.");
  assert.deepEqual(both.args, ["acp"]);
  assert.deepEqual((setupOf(both, advertised).params as Record<string, unknown>)._meta, { antigravity: { systemPrompt: { append: "ROLE one\n\nROLE two\n\nYou moved to /cell." } } });

  const placementOnly = composeSpawn(spec, "agy", { cwd: "/work", args: ["acp"], providerSessionId: "saved" }, [], "You moved to /cell.");
  const resumed = setupOf(placementOnly, advertised);
  assert.equal(resumed.method, "session/resume");
  assert.deepEqual((resumed.params as Record<string, unknown>)._meta, { antigravity: { systemPrompt: { append: "You moved to /cell." } } });

  const silent = composeSpawn(spec, "agy", { cwd: "/work", args: ["acp", "--append-system-prompt", "ROLE"], providerSessionId: null });
  assert.equal("_meta" in (setupOf(silent, { jsonrpc: "2.0", id: 1, result: { agentCapabilities: {} } }).params as Record<string, unknown>), false);
  const none = composeSpawn(spec, "agy", { cwd: "/work", args: ["acp"], providerSessionId: null });
  assert.equal("_meta" in (setupOf(none, advertised).params as Record<string, unknown>), false);
});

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

test("a live agy ACP bee maps tools, permission requests and usage, interrupts, and resumes its session", { timeout: 180_000 }, async () => {
  const { dir, cleanup } = makeDaemonDir();
  const log = join(dir, "agy-stub.ndjson");
  const agents = { agy: { ...BUILTIN_AGENTS.agy!, command: wrapper(dir), env: { AGY_CLI_DISABLE_AUTO_UPDATE: "1", AGY_STUB_LOG: log } } };
  const config = JSON.parse(readFileSync(join(dir, "config.json"), "utf8")) as { agents?: Record<string, unknown> };
  writeFileSync(join(dir, "config.json"), JSON.stringify({ ...config, agents: { ...config.agents, ...agents } }));
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(dir, { env: { HIVE_GATEWAYS_DISABLE: "1" } });
    const client = await daemon.client();
    assert.ok((await client.request<DeployInfoResult>("deployInfo")).capabilities.includes("agy.acp.v1"), "clients can tell this daemon runs agy over ACP");
    const view = async (beeId: string) => client.request<ViewResult>("view", { beeId });
    const row = async (beeId: string) => (await client.request<ListResult>("list", {})).views.find((entry) => entry.bee?.id === beeId)?.bee;
    const added = await client.request<{ account: { id: string; homePath: string } }>("account.add", { harness: "agy", label: "stub-signin" });
    mkdirSync(join(added.account.homePath, ".gemini", "antigravity-cli"), { recursive: true });
    writeFileSync(join(added.account.homePath, ".gemini", "antigravity-cli", "honeybee-auth.json"), JSON.stringify({ method: "oauth-personal" }));
    writeFileSync(join(added.account.homePath, ".gemini", "antigravity-cli", "antigravity-oauth-token"), JSON.stringify({ access_token: "fake-access", refresh_token: "fake-refresh", expiry: new Date(Date.now() + 3_600_000).toISOString() }));
    await client.request("account.capture", { id: added.account.id });
    const { beeId } = await client.request<SpawnResult>("spawn", {
      name: "agy-acp", agent: "agy", cwd: dir, account: added.account.id,
      args: ["--dangerously-skip-permissions", "acp", "--model", "gemini-4-argon", "--effort", "low"],
    });
    await waitFor(async () => (await view(beeId)).view.runtimeState === "idle" ? true : null, "agy ACP booted to idle", 60_000);

    const boot = stubLog(log);
    assert.deepEqual(boot[0], { argv: ["acp"], autoUpdateDisabled: "true", authMethodEnv: "" }, "an OAuth agy account names no ACP auth method; the competing env is blanked");
    assert.equal(boot.some((m) => m.method === "authenticate"), false, "stored login: no authenticate");
    await waitFor(async () => (await view(beeId)).runtime?.harnessVersion === "1.5.18" ? true : null, "the runtime row carries the version agy reported at initialize", 10_000);
    const placed = boot.find((m) => "geminiDir" in m) as { geminiDir: string; home: string } | undefined;
    assert.equal(placed?.geminiDir, join(added.account.homePath, ".gemini"), "agy keeps its own files in the account home, named by --gemini-dir");
    assert.notEqual(placed?.home, added.account.homePath, "the session's HOME stays the person's, though the bee's stored env still names the account home as bees started before this change do");
    assert.deepEqual(boot.filter((m) => m.method === "session/set_config_option").map((m) => [(m.params as Record<string, unknown>).configId, (m.params as Record<string, unknown>).value]), [["model", "gemini-4-argon"], ["thought_level", "low"]]);
    const sessionId = (await view(beeId)).bee?.providerSessionId;
    assert.match(String(sessionId), /^agy-session-/);

    await client.request("send", { beeId, body: "TOOL-PROBE" });
    await waitFor(async () => (await row(beeId))?.turns === 1 ? true : null, "tool turn counted on the bee row", 60_000);
    const answered = stubLog(log).find((m) => m.id === "1" && "result" in m);
    assert.deepEqual(answered?.result, { outcome: { outcome: "selected", optionId: "allow" } }, "--dangerously-skip-permissions answers allow_once");
    const after = await row(beeId);
    assert.equal(after?.lastModel, "gemini-4-argon-low");
    assert.deepEqual(after?.tokens, { input: 200, output: 20, cacheRead: 80, cacheWrite: 0 });

    const logPath = (await view(beeId)).bee?.sessionLogPath;
    assert.ok(logPath, "session log path");
    const events = project(logPath);
    const texts = events.flatMap((event) => event.kind === "message" ? [`${event.role}:${event.text}`] : []);
    assert.ok(texts.includes("user:TOOL-PROBE") || texts.some((text) => text.startsWith("user:") && text.includes("TOOL-PROBE")));
    assert.ok(texts.includes("system:Permission requested: echo stub > stub.txt [allow (allow_once), deny (reject_once)]"));
    assert.ok(texts.includes("system:Permission allowed: echo stub > stub.txt"));
    assert.ok(texts.includes("assistant:ran the command"));
    const call = events.find((event) => event.kind === "tool_call");
    assert.deepEqual(call && call.kind === "tool_call" ? [call.callId, call.name, call.input] : null, ["call_1", "echo stub > stub.txt", { CommandLine: "echo stub > stub.txt" }]);
    const result = events.find((event) => event.kind === "tool_result");
    assert.equal(result?.kind === "tool_result" && !result.isError, true);
    const usage = events.find((event) => event.kind === "token_usage");
    assert.deepEqual(usage?.kind === "token_usage" ? [usage.usage, usage.model, usage.modelContextWindow] : null,
      [{ input: 200, output: 20, cacheRead: 80, cacheWrite: 0, reasoning: 6, total: 300 }, "gemini-4-argon-low", 1048576]);

    await waitFor(async () => (await view(beeId)).view.runtimeState === "idle" ? true : null, "tool turn ended", 30_000);
    await client.request("send", { beeId, body: "WAIT-FOR-CANCEL" });
    const assistantTexts = () => project(logPath).flatMap((event) => event.kind === "message" && event.role === "assistant" ? [event.text] : []);
    await waitFor(async () => (await view(beeId)).view.working && assistantTexts().includes("working") ? true : null, "agy is inside the turn to cancel", 30_000);
    const interrupted = await client.request<InterruptResult>("bee.interrupt", { beeId });
    assert.equal(interrupted.interrupted, true, "the interrupt reaches the running turn");
    await waitFor(async () => (await view(beeId)).view.runtimeState === "idle" ? true : null, "interrupted turn ended", 30_000);
    assert.ok(stubLog(log).some((m) => m.method === "session/cancel"), "interrupt sends session/cancel");
    const lastTurnEnd = () => project(logPath).filter((event) => event.kind === "turn_end").at(-1);
    await waitFor(() => lastTurnEnd()?.finishReason === "cancelled", "cancelled turn end in the session log", 30_000);
    assert.deepEqual(lastTurnEnd(), { kind: "turn_end", ts: null, finishReason: "cancelled", interrupted: true });

    const generation = (await view(beeId)).view.generation!;
    await client.request("stop", { beeId });
    await waitFor(async () => (await view(beeId)).view.runtimeState === "stopped" ? true : null, "stopped", 30_000);
    await client.request("send", { beeId, body: "after resume" });
    await waitFor(async () => {
      const current = await view(beeId);
      return current.view.generation! > generation && current.view.runtimeState === "idle" && stubLog(log).some((m) => m.method === "session/prompt" && JSON.stringify(m.params).includes("after resume")) ? true : null;
    }, "revived generation resumed and answered", 60_000);
    const resume = stubLog(log).find((m) => m.method === "session/resume");
    assert.equal((resume?.params as Record<string, unknown> | undefined)?.sessionId, sessionId, "the next generation resumes the same agy session");
    assert.equal((await view(beeId)).bee?.providerSessionId, sessionId);
  } finally {
    await daemon?.stop();
    cleanup();
  }
});

test("leased agy: installing rotated lease material stops idle agy runtimes cleanly and revives with session/resume on next mail", { timeout: 180_000 }, async () => {
  const { dir, cleanup } = makeDaemonDir();
  const log = join(dir, "agy-stub.ndjson");
  const agents = { agy: { ...BUILTIN_AGENTS.agy!, command: wrapper(dir), env: { AGY_CLI_DISABLE_AUTO_UPDATE: "1", AGY_STUB_LOG: log } } };
  const config = JSON.parse(readFileSync(join(dir, "config.json"), "utf8")) as { agents?: Record<string, unknown> };
  writeFileSync(join(dir, "config.json"), JSON.stringify({ ...config, agents: { ...config.agents, ...agents } }));
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(dir, { env: { HIVE_GATEWAYS_DISABLE: "1" } });
    const client = await daemon.client();
    const view = async (beeId: string) => client.request<ViewResult>("view", { beeId });
    const authFile = ".gemini/antigravity-cli/honeybee-auth.json";
    const tokenFile = ".gemini/antigravity-cli/antigravity-oauth-token";
    const b64 = (value: unknown) => Buffer.from(JSON.stringify(value), "utf8").toString("base64");
    const baseLease = {
      id: "agy-shared",
      harness: "agy",
      label: "shared",
      shareId: "share-agy-rotate1",
      authorityNodeId: "authority-node",
      epoch: 1,
    };
    const token1 = { access_token: "leased-token-gen1", token_type: "Bearer", refresh_token: "", expiry: new Date(Date.now() + 3_600_000).toISOString() };
    const installed1 = await client.request<{ account: { id: string } }>("account.lease.install", {
      ...baseLease,
      generation: 1,
      expiresAt: Math.floor((Date.now() + 3_600_000) / 1000),
      files: [
        { homeRelPath: authFile, contentB64: b64({ method: "oauth-personal" }), mode: 0o600 },
        { homeRelPath: tokenFile, contentB64: b64(token1), mode: 0o600 },
      ],
    });
    const { beeId } = await client.request<SpawnResult>("spawn", {
      name: "agy-leased-bee", agent: "agy", cwd: dir, account: installed1.account.id,
      args: ["--dangerously-skip-permissions", "acp"],
    });
    await waitFor(async () => (await view(beeId)).view.runtimeState === "idle" ? true : null, "leased agy booted to idle", 60_000);
    const gen1 = (await view(beeId)).view.generation!;
    const sessionId = (await view(beeId)).bee?.providerSessionId;
    assert.ok(sessionId);

    // Re-installing identical token bytes with an extended lease window keeps the idle runtime alive.
    await client.request("account.lease.install", {
      ...baseLease,
      generation: 1,
      expiresAt: Math.floor((Date.now() + 4_000_000) / 1000),
      files: [
        { homeRelPath: authFile, contentB64: b64({ method: "oauth-personal" }), mode: 0o600 },
        { homeRelPath: tokenFile, contentB64: b64(token1), mode: 0o600 },
      ],
    });
    assert.equal((await view(beeId)).view.runtimeState, "idle");
    assert.equal((await view(beeId)).view.generation, gen1);

    // Installing new rotated token bytes stops the idle agy runtime cleanly.
    const token2 = { access_token: "leased-token-gen2", token_type: "Bearer", refresh_token: "", expiry: new Date(Date.now() + 7_200_000).toISOString() };
    await client.request("account.lease.install", {
      ...baseLease,
      generation: 2,
      expiresAt: Math.floor((Date.now() + 7_200_000) / 1000),
      files: [
        { homeRelPath: authFile, contentB64: b64({ method: "oauth-personal" }), mode: 0o600 },
        { homeRelPath: tokenFile, contentB64: b64(token2), mode: 0o600 },
      ],
    });
    await waitFor(async () => {
      const current = await view(beeId);
      return current.view.runtimeState === "stopped" && current.runtime?.exitCause === "stopped_by_system" ? true : null;
    }, "idle agy runtime stopped after lease rotation", 30_000);

    // Sending mail revives into generation 2 with session/resume.
    await client.request("send", { beeId, body: "after lease rotation" });
    await waitFor(async () => {
      const current = await view(beeId);
      return current.view.generation! > gen1 && current.view.runtimeState === "idle"
        && stubLog(log).some((m) => m.method === "session/prompt" && JSON.stringify(m.params).includes("after lease rotation"))
        ? true : null;
    }, "revived generation resumed after lease rotation", 60_000);
    const resume = stubLog(log).find((m) => m.method === "session/resume");
    assert.equal((resume?.params as Record<string, unknown> | undefined)?.sessionId, sessionId);
  } finally {
    await daemon?.stop();
    cleanup();
  }
});

test("leased agy: mail landing in the same tick as lease rotation and mid-turn rotations both let the turn finish before restarting", { timeout: 180_000 }, async () => {
  const { dir, cleanup } = makeDaemonDir();
  const log = join(dir, "agy-stub.ndjson");
  const agents = { agy: { ...BUILTIN_AGENTS.agy!, command: wrapper(dir), env: { AGY_CLI_DISABLE_AUTO_UPDATE: "1", AGY_STUB_LOG: log } } };
  const config = JSON.parse(readFileSync(join(dir, "config.json"), "utf8")) as { agents?: Record<string, unknown> };
  writeFileSync(join(dir, "config.json"), JSON.stringify({ ...config, agents: { ...config.agents, ...agents } }));
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(dir, { env: { HIVE_GATEWAYS_DISABLE: "1" } });
    const client = await daemon.client();
    const view = async (beeId: string) => client.request<ViewResult>("view", { beeId });
    const row = async (beeId: string) => (await client.request<ListResult>("list", {})).views.find((entry) => entry.bee?.id === beeId)?.bee;
    const rotationStop = async (beeId: string, generation: number) => {
      const { rows } = await client.request<AuditTailResult>("audit.tail", { beeId, limit: 500 });
      const command = rows
        .flatMap((entry) => entry.kind === "command.enqueued" ? [(entry.payload as { command: CommandRow }).command] : [])
        .find((queued) => queued.args.reason === "lease_rotated" && queued.targetGeneration === generation);
      assert.ok(command, "the lease install queued a stop for the busy generation");
      const history = rows.filter((entry) => (entry.payload as { commandId?: number }).commandId === command.id);
      return {
        dueAt: Math.max(command.nextAttemptAt, ...history.map((entry) => (entry.payload as { nextAttemptAt?: number }).nextAttemptAt ?? 0)),
        executed: history.some((entry) => entry.kind === "command.completed"),
      };
    };
    const assertDueRotationStopWaitsForTurn = async (beeId: string, generation: number) => {
      await waitFor(async () => (await view(beeId)).view.runtimeState === "running" ? true : null, "daemon saw the held turn start", 30_000);
      const { dueAt } = await rotationStop(beeId, generation);
      await waitFor(() => Date.now() > dueAt, "rotation stop is due", 30_000);
      const later = await client.request<SpawnResult>("spawn", { name: `queued-after-rotation-${generation}`, agent: "stub", cwd: dir });
      await waitFor(async () => (await view(later.beeId)).view.runtimeState === "idle" ? true : null, "daemon ran a command queued after the due rotation stop", 30_000);
      assert.equal((await rotationStop(beeId, generation)).executed, false, "the due rotation stop does not run mid-turn");
    };
    const authFile = ".gemini/antigravity-cli/honeybee-auth.json";
    const tokenFile = ".gemini/antigravity-cli/antigravity-oauth-token";
    const b64 = (value: unknown) => Buffer.from(JSON.stringify(value), "utf8").toString("base64");
    const baseLease = {
      id: "agy-shared-race",
      harness: "agy",
      label: "shared-race",
      shareId: "share-agy-rotate2",
      authorityNodeId: "authority-node",
      epoch: 1,
    };
    const installGen = async (generation: number, suffix: string, ttlMs: number) =>
      client.request<{ account: { id: string; homePath: string } }>("account.lease.install", {
        ...baseLease,
        generation,
        expiresAt: Math.floor((Date.now() + ttlMs) / 1000),
        files: [
          { homeRelPath: authFile, contentB64: b64({ method: "oauth-personal" }), mode: 0o600 },
          { homeRelPath: tokenFile, contentB64: b64({ access_token: `leased-token-${suffix}`, token_type: "Bearer", refresh_token: "", expiry: new Date(Date.now() + ttlMs).toISOString() }), mode: 0o600 },
        ],
      });

    const installed1 = await installGen(1, "gen1", 3_600_000);
    const holdFile = join(installed1.account.homePath, "agy-stub-hold-permission");
    const { beeId } = await client.request<SpawnResult>("spawn", {
      name: "agy-leased-race", agent: "agy", cwd: dir, account: installed1.account.id,
      args: ["--dangerously-skip-permissions", "acp"],
    });
    await waitFor(async () => (await view(beeId)).view.runtimeState === "idle" ? true : null, "leased agy booted to idle", 60_000);
    const gen1 = (await view(beeId)).view.generation!;
    const sessionId = (await view(beeId)).bee?.providerSessionId;
    assert.ok(sessionId);

    // 1. Same-tick mail + lease install while idle: the turn must survive and complete on gen 1 before stopping.
    writeFileSync(holdFile, "hold");
    await Promise.all([
      client.request("send", { beeId, body: "SLOW-PERMISSION same-tick" }),
      installGen(2, "gen2", 5_400_000),
    ]);
    await waitFor(() => stubLog(log).some((m) => "permissionPending" in m) ? true : null, "same-tick turn started on gen 1", 30_000);
    await assertDueRotationStopWaitsForTurn(beeId, gen1);
    assert.equal((await view(beeId)).view.generation, gen1, "same-tick turn was not killed before starting");
    assert.equal((await view(beeId)).view.runtimeState, "running", "runtime stays running through the turn despite pending lease rotation");
    rmSync(holdFile, { force: true });
    await waitFor(async () => (await row(beeId))?.turns === 1 ? true : null, "same-tick turn survived and completed", 30_000);
    await waitFor(async () => {
      const current = await view(beeId);
      return current.view.runtimeState === "stopped" && current.runtime?.exitCause === "stopped_by_system" ? true : null;
    }, "gen 1 stopped cleanly after same-tick turn ended", 30_000);

    // 2. Next mail revives gen 2; rotating the lease MID-TURN lets the busy turn finish before stopping gen 2.
    writeFileSync(holdFile, "hold");
    await client.request("send", { beeId, body: "SLOW-PERMISSION mid-turn" });
    await waitFor(async () => {
      const current = await view(beeId);
      return current.view.generation! > gen1 && current.view.runtimeState === "running"
        && stubLog(log).filter((m) => "permissionPending" in m).length >= 2 ? true : null;
    }, "gen 2 revived and entered mid-turn", 60_000);
    const gen2 = (await view(beeId)).view.generation!;
    await installGen(3, "gen3", 7_200_000);
    await assertDueRotationStopWaitsForTurn(beeId, gen2);
    assert.equal((await view(beeId)).view.generation, gen2, "busy gen 2 stays alive during mid-turn lease rotation");
    assert.equal((await view(beeId)).view.runtimeState, "running");
    rmSync(holdFile, { force: true });
    await waitFor(async () => (await row(beeId))?.turns === 2 ? true : null, "mid-turn gen 2 turn completed", 30_000);
    await waitFor(async () => {
      const current = await view(beeId);
      return current.view.generation === gen2 && current.view.runtimeState === "stopped" && current.runtime?.exitCause === "stopped_by_system" ? true : null;
    }, "gen 2 stopped cleanly after its in-flight turn finished", 30_000);
    assert.equal((await view(beeId)).bee?.providerSessionId, sessionId);
  } finally {
    await daemon?.stop();
    cleanup();
  }
});
