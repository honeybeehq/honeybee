import assert from "node:assert/strict";
import { test } from "node:test";
import { agyAcpAdapter, agyPromptEndSignals } from "../src/agy.ts";
import type { AdapterSignal } from "../src/types.ts";

const PROMPT_ID = 1007;
const end = (row: Record<string, unknown>): AdapterSignal[] => agyPromptEndSignals({ jsonrpc: "2.0", id: PROMPT_ID, ...row });

test("agy stop: end_turn clears flags; cancelled, max_tokens and max_turn_requests end the turn plainly", () => {
  assert.deepEqual(end({ result: { stopReason: "end_turn" } }).at(-1), { kind: "turn_ended" });
  assert.ok(end({ result: { stopReason: "end_turn" } }).some((signal) => signal.kind === "flag" && signal.action === "clear"));
  for (const stopReason of ["cancelled", "max_tokens", "max_turn_requests"]) {
    assert.deepEqual(end({ result: { stopReason } }), [{ kind: "turn_ended" }], stopReason);
  }
});

test("agy stop: stopReason refusal is a typed rate limit with an unknown reset and a quota boundary that holds the turn", () => {
  const signals = end({ result: { stopReason: "refusal" } });
  assert.deepEqual(signals, [
    { kind: "flag", flag: "resource_blocked", action: "set", detail: "agy rate limited: agy ended the turn with stopReason refusal",
      quota: { harness: "agy", window: "other", resetsAt: null, providerCategory: "acp_refusal" } },
    { kind: "turn_ended", stop: { reason: "rate_limited", stopReason: "refusal", detail: "agy ended the turn with stopReason refusal" } },
  ]);
});

test("agy stop: a 429 / RESOURCE_EXHAUSTED error is a rate limit; the reset time is kept only when agy states one", () => {
  const stated = end({ error: { code: 429, message: "Resource has been exhausted (e.g. check quota).", data: { status: "RESOURCE_EXHAUSTED", resetTime: "2026-11-28T22:00:00Z" } } });
  const resetsAt = Date.parse("2026-11-28T22:00:00Z");
  assert.deepEqual(stated, [
    { kind: "flag", flag: "resource_blocked", action: "set", detail: "agy rate limited: Resource has been exhausted (e.g. check quota).",
      quota: { harness: "agy", window: "other", resetsAt, providerCategory: "acp_rate_limit_error" }, resetsAt },
    { kind: "turn_ended", stop: { reason: "rate_limited", detail: "Resource has been exhausted (e.g. check quota).", errorCode: 429, resetsAt } },
  ]);

  const delayed = end({ error: { code: -32603, message: "upstream error", data: { status: "RESOURCE_EXHAUSTED", details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "37s" }] } } });
  const stop = delayed.find((signal) => signal.kind === "turn_ended");
  assert.deepEqual(stop, { kind: "turn_ended", stop: { reason: "rate_limited", detail: "upstream error", errorCode: -32603, retryAfterSeconds: 37 } }, "a relative delay is reported as agy said it, never turned into a reset time");
  assert.equal(delayed.some((signal) => signal.kind === "flag" && signal.resetsAt !== undefined), false);

  const text = end({ error: { code: -32603, message: "429 Too Many Requests: rate limit exceeded" } });
  assert.equal(text.find((signal) => signal.kind === "turn_ended")?.kind === "turn_ended" && (text.at(-1) as { stop?: { reason: string } }).stop?.reason, "rate_limited");
  const epoch = end({ error: { code: 429, message: "quota exhausted", data: { resetsAt: 1795900000 } } });
  assert.equal((epoch.at(-1) as { stop?: { resetsAt?: number } }).stop?.resetsAt, 1795900000 * 1000, "epoch seconds become epoch ms");
});

test("agy stop: an unrecognised stopReason or error is a typed unknown stop, never a normal turn end", () => {
  assert.deepEqual(end({ result: { stopReason: "context_exhausted" } }), [
    { kind: "turn_ended", stop: { reason: "unknown_stop_reason", stopReason: "context_exhausted", detail: "agy ended the turn with an unrecognised stopReason context_exhausted" } },
  ]);
  assert.deepEqual(end({ error: { code: -32603, message: "Internal error" } }), [
    { kind: "turn_ended", stop: { reason: "unknown_stop_reason", detail: "Internal error", errorCode: -32603 } },
  ]);
  const overloaded = end({ error: { code: -32603, message: "The model is overloaded" } });
  assert.deepEqual(overloaded.map((signal) => signal.kind), ["flag", "turn_ended"]);
  assert.equal((overloaded.at(-1) as { stop?: { reason: string } }).stop?.reason, "unknown_stop_reason");
  assert.equal(end({ error: "boom" }).length, 1);
  assert.equal((end({ error: "boom" })[0] as { stop?: { reason: string } }).stop?.reason, "unknown_stop_reason");
});

test("agy stop: an auth error on a prompt flags auth_needed and is not a rate limit", () => {
  assert.deepEqual(end({ error: { code: -32000, message: "Authentication required" } }), [
    { kind: "flag", flag: "auth_needed", action: "set", detail: "Authentication required" },
    { kind: "turn_ended" },
  ]);
  assert.deepEqual(end({ error: { code: 401, message: "authentication failed or timed out" } })[0], { kind: "flag", flag: "auth_needed", action: "set", detail: "authentication failed or timed out" });
});

test("agy stop: the ACP adapter routes prompt responses through the classifier", () => {
  const adapter = agyAcpAdapter({ cwd: "/work", allowPermissions: false });
  assert.deepEqual(adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", id: PROMPT_ID, result: { stopReason: "refusal" } })), end({ result: { stopReason: "refusal" } }));
  assert.deepEqual(adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", id: PROMPT_ID, result: { stopReason: "bogus" } })), end({ result: { stopReason: "bogus" } }));
});
