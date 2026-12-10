import assert from "node:assert/strict";
import { test } from "node:test";
import { agyAcpAdapter, agyReplyErrorSignals, AGY_REPLY_ERROR_MAX_CHARS } from "../src/agy.ts";
import type { AdapterSignal } from "../src/types.ts";

const REAL_400 = "\n⚠ INVALID_ARGUMENT (code 400): * GenerateContentRequest.tools[0].function_declarations[32].parameters.properties[props].items: missing field.\n";
const PROMPT_ID = 1007;

function chunk(text: string): string {
  return JSON.stringify({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "s", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } } });
}

function turn(chunks: string[], end: Record<string, unknown> = { result: { stopReason: "end_turn" } }): AdapterSignal[] {
  const adapter = agyAcpAdapter({ cwd: "/work", allowPermissions: false });
  adapter.encodeMessage("Hello Neon!", { sessionId: "s", messageId: PROMPT_ID - 1000 } as never);
  for (const text of chunks) adapter.parseLine(chunk(text));
  return adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", id: PROMPT_ID, ...end }));
}

test("agy reply error: the real 400 that agy sent as the whole reply with end_turn is a typed provider_error stop carrying the text", () => {
  assert.deepEqual(turn([REAL_400]), [{
    kind: "turn_ended",
    stop: { reason: "provider_error", stopReason: "end_turn", errorCode: 400, detail: REAL_400.trim() },
  }]);
  assert.deepEqual(turn(["\n⚠ INVALID_ARGUMENT (code 400): * GenerateContentRequest.tools[0]", ".function_declarations[32].parameters.properties[props].items: missing field.\n"]), turn([REAL_400]), "split across chunks");
});

test("agy reply error: an envelope for a limit is rate_limited and one for sign-in flags auth_needed", () => {
  const limited = agyReplyErrorSignals("⚠ RESOURCE_EXHAUSTED (code 429): Resource has been exhausted (e.g. check quota).");
  assert.deepEqual(limited, [
    { kind: "flag", flag: "resource_blocked", action: "set", detail: "agy rate limited: matched reply error RESOURCE_EXHAUSTED (code 429): Resource has been exhausted (e.g. check quota)." },
    { kind: "turn_ended", stop: { reason: "rate_limited", stopReason: "end_turn", errorCode: 429, detail: "matched reply error RESOURCE_EXHAUSTED (code 429): Resource has been exhausted (e.g. check quota)." } },
  ]);
  const auth = agyReplyErrorSignals("⚠ UNAUTHENTICATED (code 401): Request had invalid authentication credentials.");
  assert.deepEqual(auth?.map((signal) => signal.kind === "flag" ? signal.flag : signal.kind === "turn_ended" ? signal.stop?.reason : signal.kind), ["auth_needed", "provider_error"]);
  assert.equal(agyReplyErrorSignals("⚠️ INTERNAL (code 500): An internal error has occurred.")?.length, 1);
});

test("agy reply error: expired leased OAuth agent executor error flags auth_needed instead of clearing it", () => {
  const realExpired = "⚠ agent executor error: generating and executing: request failed: Post \"https://cloudcode-pa.googleapis.com/v1internal:streamGenerateContent\": oauth2: token expired and refresh token is not set";
  const signals = turn([realExpired]);
  assert.deepEqual(signals, [
    { kind: "flag", flag: "auth_needed", action: "set", detail: realExpired },
    { kind: "turn_ended", stop: { reason: "provider_error", stopReason: "end_turn", detail: realExpired } },
  ]);
  const bareExecutor = "agent executor error: generating and executing: oauth2: token expired and refresh token is not set";
  assert.deepEqual(agyReplyErrorSignals(bareExecutor), [
    { kind: "flag", flag: "auth_needed", action: "set", detail: bareExecutor },
    { kind: "turn_ended", stop: { reason: "provider_error", stopReason: "end_turn", detail: bareExecutor } },
  ]);
  const quoted = `Earlier I saw: ${realExpired}`;
  assert.equal(agyReplyErrorSignals(quoted), null, "prose quoting the error is not reclassified");
});

test("agy reply error: ordinary prose, including prose that quotes the error, ends the turn normally", () => {
  const prose = [
    "Hello! How can I help you today?",
    "The call failed with INVALID_ARGUMENT (code 400): the items field was missing.",
    `Here is what agy printed:${REAL_400}`,
    `${REAL_400}\nI fixed the schema and retried; it works now.`.replace("⚠", "Earlier I saw: ⚠"),
    "⚠ Warning (code 400): this is a note, not an error status.",
    "⚠ NOT_A_STATUS (code 400): looks like an envelope but the status is not a gRPC code.",
    "⚠ INVALID_ARGUMENT (code 40): wrong code width.",
    "",
  ];
  for (const text of prose) {
    const signals = turn(text === "" ? [] : [text]);
    assert.deepEqual(signals.at(-1), { kind: "turn_ended" }, JSON.stringify(text));
    assert.equal(signals.some((signal) => signal.kind === "turn_ended" && signal.stop !== undefined), false, JSON.stringify(text));
  }
});

test("agy reply error: a reply longer than the cap, a replayed chunk, a later turn, or a non-end_turn stop is never reclassified", () => {
  assert.deepEqual(turn([REAL_400, "x".repeat(AGY_REPLY_ERROR_MAX_CHARS)]).at(-1), { kind: "turn_ended" });
  assert.deepEqual(turn([REAL_400], { result: { stopReason: "cancelled" } }), [{ kind: "turn_ended" }]);
  assert.equal((turn([REAL_400], { error: { code: -32603, message: "Internal error" } }).at(-1) as { stop?: { reason: string } }).stop?.reason, "unknown_stop_reason");

  const adapter = agyAcpAdapter({ cwd: "/work", allowPermissions: false });
  adapter.encodeMessage("one", { sessionId: "s", messageId: 7 } as never);
  adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "s", _meta: { isReplay: true }, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: REAL_400 } } } }));
  assert.deepEqual(adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", id: PROMPT_ID, result: { stopReason: "end_turn" } })).at(-1), { kind: "turn_ended" });
  adapter.parseLine(chunk(REAL_400));
  assert.equal((adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", id: PROMPT_ID, result: { stopReason: "end_turn" } })).at(-1) as { stop?: { reason: string } }).stop?.reason, "provider_error");
  adapter.encodeMessage("two", { sessionId: "s", messageId: 8 } as never);
  adapter.parseLine(chunk("All good now."));
  assert.deepEqual(adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", id: 1008, result: { stopReason: "end_turn" } })).at(-1), { kind: "turn_ended" }, "the next turn starts with an empty reply");
});
