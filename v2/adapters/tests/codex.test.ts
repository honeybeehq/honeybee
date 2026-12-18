/**
 * Codex adapter unit tests (spec 03 test tier 1).
 *
 * Fixture provenance: message shapes reconstructed from the previous system's
 * adapter (protocol names verbatim from the generated app-server bindings,
 * codex-cli 0.142.5): initialize/initialized handshake, thread/start response
 * `{thread:{id}}`, TurnCompletedNotification `{threadId,turn}`,
 * RateLimitSnapshot `{rateLimitReachedType, primary:{resetsAt}, …}`,
 * ErrorNotification `{error:{message}}`. Reconstructed, not captured — the
 * manual smoke (v2/driver-hsr/SMOKE.md) must verify against a live app-server.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { codexAdapter, codexRateLimitSignals, codexThreadRequest } from "../src/codex.ts";
import type { AdapterSignal } from "../src/types.ts";

const adapter = codexAdapter({ cwd: "/tmp/work", model: "gpt-5.2" });

function onlyRespond(signals: AdapterSignal[]): string[] {
  assert.equal(signals.length, 1);
  const s = signals[0]!;
  assert.equal(s.kind, "respond");
  return s.kind === "respond" ? s.lines : [];
}

test("codex: bootLines is a single initialize request", () => {
  const lines = adapter.bootLines();
  assert.equal(lines.length, 1);
  const req = JSON.parse(lines[0]!) as Record<string, unknown>;
  assert.equal(req.jsonrpc, "2.0");
  assert.equal(req.id, 1);
  assert.equal(req.method, "initialize");
});

test("codex: initialize response → respond with initialized + thread/start (ack-ordered handshake)", () => {
  const lines = onlyRespond(adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} })));
  assert.equal(lines.length, 2);
  assert.deepEqual(JSON.parse(lines[0]!), { jsonrpc: "2.0", method: "initialized" });
  const threadStart = JSON.parse(lines[1]!) as { id: number; method: string; params: Record<string, unknown> };
  assert.equal(threadStart.method, "thread/start");
  assert.equal(threadStart.id, 2);
  assert.deepEqual(threadStart.params, {
    model: "gpt-5.2",
    cwd: "/tmp/work",
    approvalPolicy: "never",
    sandbox: "danger-full-access",
  });
});

test("codex: thread/start response → booted(threadId) + spawn_failed clear + turn_ended", () => {
  const line = JSON.stringify({ jsonrpc: "2.0", id: 2, result: { thread: { id: "thread-abc" } } });
  assert.deepEqual(adapter.parseLine(line), [
    { kind: "booted", sessionId: "thread-abc" },
    { kind: "flag", flag: "spawn_failed", action: "clear", detail: "runtime booted" },
    { kind: "turn_ended" },
  ]);
});

test("codex: turn/started → turn_started; turn/completed → clears + turn_ended", () => {
  assert.deepEqual(
    adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", method: "turn/started", params: { threadId: "t", turn: { id: "turn-1" } } })),
    [{ kind: "turn_started", turnId: "turn-1", threadId: "t" }], // v6: the turn id rides along (turn/interrupt needs it)
  );
  assert.deepEqual(
    adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", method: "turn/completed", params: { threadId: "t", turn: { id: "turn-1", status: "completed", error: null } } })),
    [
      { kind: "flag", flag: "auth_needed", action: "clear", detail: "successful authenticated turn" },
      { kind: "flag", flag: "resource_blocked", action: "clear", detail: "successful turn served" },
      { kind: "turn_ended", threadId: "t" },
    ],
  );
});

test("codex: error notification with auth-expiry signature → auth_needed set", () => {
  const line = JSON.stringify({
    jsonrpc: "2.0",
    method: "error",
    params: { error: { message: "Failed to refresh token: 400 Bad Request: Invalid 'refresh_token': empty string" } },
  });
  const signals = adapter.parseLine(line);
  assert.equal(signals.length, 1);
  const s = signals[0]!;
  assert.equal(s.kind, "flag");
  if (s.kind === "flag") {
    assert.equal(s.flag, "auth_needed");
    assert.equal(s.action, "set");
  }
});

test("codex: error notification with rate-limit text → resource_blocked set; generic error → []", () => {
  const rl = adapter.parseLine(JSON.stringify({
    jsonrpc: "2.0",
    method: "error",
    params: { error: { message: "429 Too Many Requests: rate limit exceeded" } },
  }));
  assert.equal(rl.length, 1);
  assert.equal(rl[0]!.kind, "flag");
  if (rl[0]!.kind === "flag") assert.equal(rl[0]!.flag, "resource_blocked");
  assert.deepEqual(
    adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", method: "error", params: { error: { message: "model exploded" } } })),
    [],
  );
});

test("codex: rateLimits reached → resource_blocked set with primary-window reset hint", () => {
  const signals = codexRateLimitSignals({
    limitId: "l1",
    rateLimitReachedType: "rate_limit_reached",
    primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: 1783034400 },
    secondary: null,
  });
  assert.equal(signals.length, 1);
  const s = signals[0]!;
  assert.equal(s.kind, "flag");
  if (s.kind === "flag") {
    assert.equal(s.flag, "resource_blocked");
    assert.equal(s.action, "set");
    assert.equal(s.resetsAt, 1783034400 * 1000, "provider-declared reset rides structurally");
    assert.match(s.detail, /rate_limit_reached/);
    assert.match(s.detail, /resets 2026-/);
  }
});

test("codex: benign rolling rateLimits update (reached null) → []", () => {
  assert.deepEqual(codexRateLimitSignals({ rateLimitReachedType: null, primary: { resetsAt: 1783034400 } }), []);
  assert.deepEqual(codexRateLimitSignals(undefined), []);
  assert.deepEqual(
    adapter.parseLine(JSON.stringify({
      jsonrpc: "2.0",
      method: "account/rateLimits/updated",
      params: { rateLimits: { rateLimitReachedType: null } },
    })),
    [],
  );
});

test("codex: mid-turn deltas, reasoning and usage notifications carry no state edge", () => {
  for (const method of ["item/agentMessage/delta", "item/reasoning/delta", "thread/tokenUsage/updated", "item/started"]) {
    assert.deepEqual(adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", method, params: { delta: "x" } })), []);
  }
  assert.deepEqual(adapter.parseLine("not json"), []);
});

test("codex: inbound server request is refused (method-not-found), never left hanging", () => {
  const lines = onlyRespond(adapter.parseLine(JSON.stringify({
    jsonrpc: "2.0",
    id: 77,
    method: "item/commandExecution/requestApproval",
    params: { command: "rm -rf /" },
  })));
  assert.deepEqual(JSON.parse(lines[0]!), {
    jsonrpc: "2.0",
    id: 77,
    error: { code: -32601, message: "unsupported server request: item/commandExecution/requestApproval" },
  });
});

test("codex: encodeMessage requires the learned thread id; idle encodes turn/start", () => {
  assert.equal(adapter.encodeMessage("hi", { sessionId: null, messageId: 3, turnActive: false, turnId: null }), null);
  const encoded = adapter.encodeMessage("hi", { sessionId: "thread-abc", messageId: 3, turnActive: false, turnId: null });
  assert.ok(encoded);
  assert.deepEqual(JSON.parse(encoded), {
    jsonrpc: "2.0",
    id: 1003,
    method: "turn/start",
    params: { threadId: "thread-abc", input: [{ type: "text", text: "hi", text_elements: [] }] },
  });
  assert.equal(adapter.acceptsMidTurn, true);
  assert.equal(adapter.midTurnMessageNeedsTurnId, true);
  assert.equal(adapter.confirmsDelivery, true);
});

test("codex: a running turn encodes turn/steer with its native id and refuses safely before that id is known", () => {
  assert.equal(
    adapter.encodeMessage("steer me", { sessionId: "thread-abc", messageId: 4, turnActive: true, turnId: null }),
    null,
  );
  const encoded = adapter.encodeMessage("steer me", {
    sessionId: "thread-abc",
    messageId: 4,
    turnActive: true,
    turnId: "turn-live",
  });
  assert.ok(encoded);
  assert.deepEqual(JSON.parse(encoded), {
    jsonrpc: "2.0",
    id: 1004,
    method: "turn/steer",
    params: {
      threadId: "thread-abc",
      input: [{ type: "text", text: "steer me", text_elements: [] }],
      expectedTurnId: "turn-live",
    },
  });
});

test("codex: turn delivery responses confirm or refuse the mailbox message; errors still surface flags", () => {
  assert.deepEqual(adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", id: 1003, result: { turnId: "turn-1" } })), [
    { kind: "delivery_confirmed", messageId: 3 },
  ]);
  const signals = adapter.parseLine(JSON.stringify({
    jsonrpc: "2.0",
    id: 1003,
    error: { code: -32000, message: "401 unauthorized" },
  }));
  assert.deepEqual(signals[0], { kind: "delivery_refused", messageId: 3 });
  assert.equal(signals[1]!.kind, "flag");
  if (signals[1]!.kind === "flag") assert.equal(signals[1]!.flag, "auth_needed");
});

test("codex: resume requests metadata only and reaches idle with the preserved conversation id", () => {
  const threadId = "01a00e69-6ee4-7cd1-955c-befcbe8d9540";
  const resumed = codexAdapter({ cwd: "/tmp/work", resumeThreadId: threadId });
  assert.equal(resumed.resumeArgs, undefined, "codex resumes through its protocol, not argv");
  const lines = onlyRespond(resumed.parseLine(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { userAgent: "codex" } })));
  assert.equal(lines.length, 2);
  assert.deepEqual(JSON.parse(lines[1]!), {
    jsonrpc: "2.0",
    id: 2,
    method: "thread/resume",
    params: { threadId, cwd: "/tmp/work", approvalPolicy: "never", sandbox: "danger-full-access", excludeTurns: true },
  });
  // fresh (no resumeThreadId) still starts a thread
  const fresh = codexAdapter({ cwd: "/tmp/work" });
  const freshLines = onlyRespond(fresh.parseLine(JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} })));
  assert.equal((JSON.parse(freshLines[1]!) as { method: string }).method, "thread/start");
  // Metadata-only resume omits thread.turns but still proves readiness.
  assert.deepEqual(resumed.parseLine(JSON.stringify({ jsonrpc: "2.0", id: 2, result: { thread: { id: threadId } } })), [
    { kind: "booted", sessionId: threadId },
    { kind: "flag", flag: "spawn_failed", action: "clear", detail: "runtime booted" },
    { kind: "turn_ended" },
  ]);
  // resume ack without a thread body → falls back to the requested id (old adapter behavior)
  const bare = resumed.parseLine(JSON.stringify({ jsonrpc: "2.0", id: 2, result: {} }));
  assert.equal(bare[0]?.kind, "booted");
  if (bare[0]?.kind === "booted") assert.equal(bare[0].sessionId, "01a00e69-6ee4-7cd1-955c-befcbe8d9540");
  // resume error (rollout gone / wrong CODEX_HOME) → no booted; error evidence surfaces only when classifiable
  const err = resumed.parseLine(JSON.stringify({ jsonrpc: "2.0", id: 2, error: { code: -32000, message: "thread not found" } }));
  assert.equal(err.length, 0);
});

test("codex v6: turn/started carries the turn id; encodeInterrupt = turn/interrupt {threadId, turnId} (null before a turn id is known); the ack parses to []", () => {
  const started = adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", method: "turn/started", params: { threadId: "t-1", turn: { id: "turn-9" } } }));
  assert.deepEqual(started, [{ kind: "turn_started", turnId: "turn-9", threadId: "t-1" }]);
  assert.deepEqual(adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", method: "turn/started", params: { threadId: "t-1" } })), [{ kind: "turn_started", threadId: "t-1" }]);
  assert.equal(adapter.encodeInterrupt!({ sessionId: "t-1", turnId: null }), null);
  assert.equal(adapter.encodeInterrupt!({ sessionId: null, turnId: "turn-9" }), null);
  const req = JSON.parse(adapter.encodeInterrupt!({ sessionId: "t-1", turnId: "turn-9" })!) as Record<string, unknown>;
  assert.equal(req.method, "turn/interrupt");
  assert.deepEqual(req.params, { threadId: "t-1", turnId: "turn-9" });
  assert.equal(typeof req.id, "number");
  assert.deepEqual(adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", id: req.id, result: {} })), []);
  // the interrupted turn completes like any turn (turn/completed → turn_ended)
  assert.ok(adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", method: "turn/completed", params: { threadId: "t-1", turn: { id: "turn-9" } } })).some((s) => s.kind === "turn_ended"));
});

test("codex v6: forkThreadId → the handshake sends thread/fork {threadId: source}; the response's NEW thread.id lands as booted; resume wins over fork", () => {
  const forked = codexAdapter({ cwd: "/tmp/w", forkThreadId: "src-thread" });
  const lines = onlyRespond(forked.parseLine(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { userAgent: "codex" } })));
  const req = JSON.parse(lines[1]!) as { method: string; params: Record<string, unknown> };
  assert.equal(req.method, "thread/fork");
  assert.equal(req.params.threadId, "src-thread");
  assert.equal(req.params.cwd, "/tmp/w");
  const booted = forked.parseLine(JSON.stringify({ jsonrpc: "2.0", id: 2, result: { thread: { id: "new-thread" } } }));
  assert.deepEqual(booted[0], { kind: "booted", sessionId: "new-thread" });
  // no fallback to the source id when the fork response carries no thread (we must never adopt the source's id)
  assert.deepEqual(forked.parseLine(JSON.stringify({ jsonrpc: "2.0", id: 2, result: {} })), []);
  // a method-not-found error (older app-server) surfaces no booted
  assert.deepEqual(forked.parseLine(JSON.stringify({ jsonrpc: "2.0", id: 2, error: { code: -32601, message: "method not found: thread/fork" } })), []);
  const both = codexThreadRequest({ cwd: "/tmp/w", resumeThreadId: "own", forkThreadId: "src" });
  assert.equal(both.method, "thread/resume", "a recorded session always wins over a fork seed");
});

test("codex: GPT-6 Astra model passes verbatim to start, resume, and fork", () => {
  const cases: ReadonlyArray<{
    options: Parameters<typeof codexThreadRequest>[0];
    expected: ReturnType<typeof codexThreadRequest>;
  }> = [
    {
      options: { cwd: "/tmp/astra", model: "gpt-6-astra" },
      expected: {
        method: "thread/start",
        params: { model: "gpt-6-astra", cwd: "/tmp/astra", approvalPolicy: "never", sandbox: "danger-full-access" },
      },
    },
    {
      options: { cwd: "/tmp/astra", model: "gpt-6-astra", resumeThreadId: "resume-thread" },
      expected: {
        method: "thread/resume",
        params: { threadId: "resume-thread", model: "gpt-6-astra", cwd: "/tmp/astra", approvalPolicy: "never", sandbox: "danger-full-access", excludeTurns: true },
      },
    },
    {
      options: { cwd: "/tmp/astra", model: "gpt-6-astra", forkThreadId: "source-thread" },
      expected: {
        method: "thread/fork",
        params: { threadId: "source-thread", model: "gpt-6-astra", cwd: "/tmp/astra", approvalPolicy: "never", sandbox: "danger-full-access" },
      },
    },
  ];

  for (const { options, expected } of cases) {
    assert.deepEqual(codexThreadRequest(options), expected);
  }
});

test("codex: developerInstructions ride on thread/start and thread/resume, not as a replacement of cwd/model", () => {
  const overlay = "Workspace placement changed (version 2).";
  const start = codexThreadRequest({ cwd: "/tmp/to", model: "gpt-5.6-sol", developerInstructions: overlay });
  assert.equal(start.method, "thread/start");
  assert.equal(start.params.developerInstructions, overlay);
  assert.equal(start.params.cwd, "/tmp/to");
  const resume = codexThreadRequest({
    cwd: "/tmp/to",
    resumeThreadId: "thread-1",
    developerInstructions: overlay,
  });
  assert.equal(resume.method, "thread/resume");
  assert.equal(resume.params.threadId, "thread-1");
  assert.equal(resume.params.excludeTurns, true);
  assert.equal(resume.params.developerInstructions, overlay);
  const handshake = onlyRespond(
    codexAdapter({ cwd: "/tmp/to", resumeThreadId: "thread-1", developerInstructions: overlay }).parseLine(
      JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} }),
    ),
  );
  const req = JSON.parse(handshake[1]!) as { method: string; params: Record<string, unknown> };
  assert.equal(req.method, "thread/resume");
  assert.equal(req.params.excludeTurns, true);
  assert.equal(req.params.developerInstructions, overlay);
  const preserved = "Always use conventional commits.";
  const composed = `${preserved}\n\n${overlay}`;
  const keep = codexThreadRequest({
    cwd: "/tmp/to",
    resumeThreadId: "thread-1",
    developerInstructions: composed,
  });
  assert.equal(keep.params.developerInstructions, composed);
  assert.match(String(keep.params.developerInstructions), /conventional commits/);
  assert.equal(codexThreadRequest({ cwd: "/tmp/to", developerInstructions: "  " }).params.developerInstructions, undefined);
});

// Sanitized protocol shapes from CO.c614, 2026-09-17 (Codex 0.154).
test("codex: usage-limit failure stays blocked after turn completion", () => {
  const error = { message: "You've hit your usage limit.", codexErrorInfo: "usageLimitExceeded" };
  const flags = new Set<string>();
  for (const event of [
    { method: "account/rateLimits/updated", params: { rateLimits: { limitId: "premium", primary: null, secondary: null, rateLimitReachedType: null, credits: { hasCredits: false, balance: "0" } } } },
    { method: "error", params: { error, willRetry: false } },
    { method: "turn/completed", params: { threadId: "t", turn: { id: "failed", status: "failed", error } } },
  ]) {
    for (const signal of adapter.parseLine(JSON.stringify(event))) {
      if (signal.kind === "flag") {
        if (signal.action === "set") flags.add(signal.flag);
        else flags.delete(signal.flag);
      }
    }
  }
  assert.deepEqual([...flags], ["resource_blocked"]);
});

test("codex: typed quota error survives unfamiliar message wording and completion-only errors", () => {
  const error = { message: "Provider declined this request", codexErrorInfo: "usageLimitExceeded" };
  for (const event of [
    { method: "error", params: { error } },
    { method: "turn/completed", params: { turn: { status: "failed", error } } },
  ]) {
    const signals = adapter.parseLine(JSON.stringify(event));
    assert.ok(signals.some(s => s.kind === "flag" && s.flag === "resource_blocked" && s.action === "set"));
    assert.ok(!signals.some(s => s.kind === "flag" && s.action === "clear"));
  }
});

test("codex: only an explicitly successful completion clears boundary flags", () => {
  for (const status of ["failed", "interrupted", "inProgress", undefined]) {
    const signals = adapter.parseLine(JSON.stringify({ method: "turn/completed", params: { threadId: "t", turn: { status } } }));
    assert.deepEqual(signals, [{ kind: "turn_ended", threadId: "t" }]);
  }
  const error = { message: "401 Unauthorized" };
  const failed = adapter.parseLine(JSON.stringify({ method: "turn/completed", params: { turn: { status: "failed", error } } }));
  assert.ok(failed.some(s => s.kind === "flag" && s.flag === "auth_needed" && s.action === "set"));
  const success = adapter.parseLine(JSON.stringify({ method: "turn/completed", params: { turn: { status: "completed", error: null } } }));
  assert.equal(success.filter(s => s.kind === "flag" && s.action === "clear").length, 2);
});

test("codex: legacy usage-limit text and failed auth retain their boundaries", () => {
  for (const [message, flag] of [["You've hit your usage limit.", "resource_blocked"], ["401 Unauthorized", "auth_needed"]]) {
    const error = { message };
    const signals = [
      { method: "error", params: { error } },
      { method: "turn/completed", params: { turn: { status: "failed", error } } },
    ].flatMap(event => adapter.parseLine(JSON.stringify(event)));
    assert.equal(signals.filter(s => s.kind === "flag" && s.flag === flag && s.action === "set").length, 2);
    assert.ok(!signals.some(s => s.kind === "flag" && s.action === "clear"));
  }
});


test("codex: fresh delivery starts a turn and refuses every known active turn", () => {
  for (const turnId of [null, "native-turn"]) {
    assert.equal(adapter.encodeMessage("fresh", { sessionId: "thread", messageId: 41, turnActive: true, turnId, freshTurn: true }), null);
  }
  const wire = adapter.encodeMessage("fresh", { sessionId: "thread", messageId: 41, turnActive: false, turnId: "old-turn", freshTurn: true });
  assert.ok(wire);
  const request = JSON.parse(wire);
  assert.equal(request.method, "turn/start");
  assert.equal(request.params.expectedTurnId, undefined);
  assert.ok(adapter.parseLine(JSON.stringify({id: request.id, error: {message: "active turn"}})).some(signal => signal.kind === "delivery_refused" && signal.messageId === 41));
});

test("codex: a thread/resume refused for another active writer is a thread-lock reason without the thread id", async () => {
  const { THREAD_WRITER_LOCKED_RETRYING_DETAIL } = await import("../../core/src/types.ts");
  const { isQuotaTextFallback } = await import("../src/quota.ts");
  const refusal = JSON.stringify({ error: { code: -32600, message: "thread 01a1f446-4290-7429-a429-000000000429 already has an active writer" }, id: 2 });
  const resumed = codexAdapter({ cwd: "/tmp/w", resumeThreadId: "01a1f446-4290-7429-a429-000000000429" }).parseLine(refusal);
  assert.deepEqual(resumed, [{ kind: "flag", flag: "resource_blocked", action: "set", detail: THREAD_WRITER_LOCKED_RETRYING_DETAIL }]);
  assert.match(THREAD_WRITER_LOCKED_RETRYING_DETAIL, /another Codex app or process — close it there/);
  assert.equal(isQuotaTextFallback(THREAD_WRITER_LOCKED_RETRYING_DETAIL), false);
  assert.deepEqual(codexAdapter({ cwd: "/tmp/w" }).parseLine(refusal), [], "a fresh thread/start never owns this reason");
});

test("codex: only an unrecognised thread/resume error logs a warning", (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const resume = () => codexAdapter({ cwd: "/tmp/w", resumeThreadId: "thread-1" });
  const reply = (message: string) => JSON.stringify({ error: { code: -32600, message }, id: 2 });
  resume().parseLine(reply("thread thread-1 already has an active writer"));
  resume().parseLine(reply("You've hit your usage limit"));
  codexAdapter({ cwd: "/tmp/w" }).parseLine(reply("thread/start failed for some reason"));
  assert.equal(warn.mock.callCount(), 0);
  assert.deepEqual(resume().parseLine(reply("thread is held by a different writer process")), []);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(String(warn.mock.calls[0]!.arguments[0]), /thread\/resume error not recognised.*-32600.*held by a different writer/);
});

test("codex: thread/status/changed systemError and non-retryable failed turn emit provider_error stop and thread failure", () => {
  const errLine = JSON.stringify({
    jsonrpc: "2.0",
    method: "error",
    params: { threadId: "t-err", turnId: "u-1", error: { message: '{"detail":"Bad Request"}' }, willRetry: false },
  });
  assert.deepEqual(adapter.parseLine(errLine), [
    { kind: "thread_error", threadId: "t-err", detail: '{"detail":"Bad Request"}', fatal: false, stopReason: "failed" },
  ]);

  const statusLine = JSON.stringify({
    jsonrpc: "2.0",
    method: "thread/status/changed",
    params: { threadId: "t-err", status: { type: "systemError" } },
  });
  assert.deepEqual(adapter.parseLine(statusLine), [
    { kind: "thread_error", threadId: "t-err", detail: "codex thread entered systemError", fatal: true, stopReason: "systemError" },
  ]);

  const completedLine = JSON.stringify({
    jsonrpc: "2.0",
    method: "turn/completed",
    params: {
      threadId: "t-err",
      willRetry: false,
      turn: { id: "u-1", status: "failed", error: { message: '{"detail":"Bad Request"}' } },
    },
  });
  assert.deepEqual(adapter.parseLine(completedLine), [
    {
      kind: "turn_ended",
      threadId: "t-err",
      stop: { reason: "provider_error", stopReason: "failed", detail: '{"detail":"Bad Request"}' },
      threadFailed: true,
    },
  ]);

  assert.deepEqual(
    adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", method: "thread/status/changed", params: { threadId: "t-err", status: { type: "idle" } } })),
    [],
  );
  assert.deepEqual(
    adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", method: "thread/status/changed", params: { threadId: "t-err", status: { type: "active" } } })),
    [],
  );
});
