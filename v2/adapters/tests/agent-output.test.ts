/**
 * Spawn-time telemetry's first-output predicate for Codex: model deltas,
 * reasoning and agent items count; the echoed user message and lifecycle
 * notifications do not.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { codexAdapter } from "../src/codex.ts";

test("agent-output.codex: agent deltas, reasoning and agent items are output; the user-message echo and turn start are not", () => {
  const adapter = codexAdapter({ cwd: "/tmp/work" });
  const output = adapter.agentOutput!;
  assert.equal(output(JSON.stringify({ method: "item/agentMessage/delta", params: { delta: "Hi" } })), true);
  assert.equal(output(JSON.stringify({ method: "item/reasoning/summaryTextDelta", params: {} })), true);
  assert.equal(output(JSON.stringify({ method: "item/started", params: { item: { type: "commandExecution", id: "c1" } } })), true);
  assert.equal(output(JSON.stringify({ method: "item/started", params: { item: { type: "userMessage", id: "u1" } } })), false);
  assert.equal(output(JSON.stringify({ method: "turn/started", params: { turn: { id: "t1" } } })), false);
  assert.equal(output(JSON.stringify({ id: 2, result: { thread: { id: "th" } } })), false);
});
