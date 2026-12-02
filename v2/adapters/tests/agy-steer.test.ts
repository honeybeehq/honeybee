import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { AGY_ACP_PROMPT_LIMIT, AGY_OPEN_PROMPT_LIMIT, AGY_STEER_HELD_TEXT, agyAcpAdapter, agySteerRefused, isAgyCheckpointState } from "../src/agy.ts";
import type { AdapterSignal, HarnessAdapter } from "../src/types.ts";
import type { TranscriptProjectedEvent } from "../src/transcript.ts";
import { createTranscriptProjector, restoreTranscriptProjector } from "../src/transcripts.ts";
import { checkpointVerifiedProjector } from "./checkpoint-helpers.ts";

const j = (value: unknown): string => JSON.stringify(value);
const LIVE = readFileSync(new URL("./fixtures/agy-acp-steer-live.jsonl", import.meta.url), "utf8").split("\n").filter(Boolean);
const CANCEL_REFUSAL = "Can't add this prompt to session s: the running prompt is being cancelled; wait for it to finish, then send this prompt again";
const PERMISSION_REFUSAL = "Can't add this prompt to session s: the running prompt is waiting for a permission or question answer; answer it or send session/cancel, then send this prompt again";

type Row = Record<string, unknown>;

function promptId(row: Row): number {
  return typeof row.id === "number" ? row.id : -1;
}

function stopReason(signals: AdapterSignal[]): string | undefined {
  const last = signals.at(-1);
  return last?.kind === "turn_ended" ? last.stop?.reason : undefined;
}

function liveScenario(first: number, last: number): string[] {
  const from = LIVE.findIndex((line) => (JSON.parse(line) as Row).method === "session/prompt" && promptId(JSON.parse(line) as Row) === first);
  const to = LIVE.findIndex((line) => (JSON.parse(line) as Row).method === undefined && promptId(JSON.parse(line) as Row) === last);
  assert.ok(from >= 0 && to > from, `the live trace holds prompts ${first} to ${last}`);
  return LIVE.slice(from, to + 1);
}

interface Replay {
  events: string[];
  written: string[];
  running(): boolean;
}

function replay(adapter: HarnessAdapter, lines: string[], opts: { cancelFromElsewhere?: boolean } = {}): Replay {
  let running = false;
  const events: string[] = [];
  const written: string[] = [];
  const apply = (signals: AdapterSignal[], source: string): void => {
    for (const signal of signals) {
      if (signal.kind === "turn_started" && !running) { running = true; events.push(`started by ${source}`); }
      if (signal.kind === "turn_ended" && running) { running = false; events.push(`ended by ${source}${signal.stop ? ` (${signal.stop.reason})` : ""}`); }
      if (signal.kind === "respond") for (const line of signal.lines) {
        const row = JSON.parse(line) as Row;
        if (row.method === "session/prompt") { written.push(line); events.push(`re-sent ${promptId(row)}`); }
      }
    }
  };
  for (const line of lines) {
    const row = JSON.parse(line) as Row;
    if (row.method === "session/prompt") {
      const params = row.params as { sessionId: string; prompt: Array<{ text: string }> };
      const encoded = adapter.encodeMessage(params.prompt[0]!.text, { sessionId: params.sessionId, messageId: promptId(row) - 1000, turnActive: running, turnId: null });
      if (encoded === null) { events.push(`held back ${promptId(row)}`); continue; }
      assert.equal(encoded, line, "the adapter writes the prompt line the live client wrote");
      written.push(encoded);
      events.push(`${running ? "steered" : "prompted"} ${promptId(row)}`);
      if (!running) { running = true; events.push(`started by ${promptId(row)}`); }
      continue;
    }
    if (row.method === "session/cancel") {
      if (!opts.cancelFromElsewhere) assert.equal(adapter.encodeInterrupt!({ sessionId: (row.params as { sessionId: string }).sessionId, turnId: null }), line);
      events.push("cancel");
      continue;
    }
    if (row.method === undefined && typeof row.id === "string") continue;
    if (row.method === undefined && promptId(row) >= 1000 && !written.some((sent) => promptId(JSON.parse(sent) as Row) === promptId(row))) continue;
    apply(adapter.parseLine(line), row.method === undefined ? `reply ${promptId(row)}` : "agy output");
  }
  return { events, written, running: () => running };
}

test("agy takes mail in the middle of a turn", () => {
  assert.equal(agyAcpAdapter({ cwd: "/work", allowPermissions: true }).acceptsMidTurn, true);
});

test("real agy 1.5.21 steer: the first prompt's early end_turn reply does not end the turn; the steer's reply does", () => {
  const adapter = agyAcpAdapter({ cwd: "/work", allowPermissions: true });
  const lines = liveScenario(1001, 1002);
  const early = lines.findIndex((line) => (JSON.parse(line) as Row).method === undefined && promptId(JSON.parse(line) as Row) === 1001);
  const steer = lines.findIndex((line) => (JSON.parse(line) as Row).method === "session/prompt" && promptId(JSON.parse(line) as Row) === 1002);
  assert.equal(early, steer + 1, "agy answers the first prompt the moment it accepts the steer");
  assert.deepEqual((JSON.parse(lines[early]!) as { result: { stopReason: string } }).result.stopReason, "end_turn");
  const run = replay(adapter, lines);
  assert.deepEqual(run.events, ["prompted 1001", "started by 1001", "steered 1002", "ended by reply 1002"]);
  assert.equal(run.running(), false);
  const titles = lines.flatMap((line) => {
    const update = ((JSON.parse(line) as Row).params as { update?: Row } | undefined)?.update;
    return update?.sessionUpdate === "tool_call" ? [String(update.title)] : [];
  });
  assert.deepEqual(titles, ["sleep 4; echo step-1", "echo steer-received", "sleep 4; echo step-2", "sleep 4; echo step-3", "sleep 4; echo step-4"], "agy read the steer at the next tool boundary, before step 2");
});

test("real agy 1.5.21 cancel: no steer is written while the adapter's own cancel is in flight; the next prompt starts a new turn", () => {
  const adapter = agyAcpAdapter({ cwd: "/work", allowPermissions: true });
  const run = replay(adapter, liveScenario(2001, 2003));
  assert.deepEqual(run.events, ["prompted 2001", "started by 2001", "cancel", "held back 2002", "ended by reply 2001", "prompted 2003", "started by 2003", "ended by reply 2003"]);
});

test("real agy 1.5.21 refusal during a cancel the adapter did not send: the steer is kept and re-sent when the cancelled prompt answers", () => {
  const adapter = agyAcpAdapter({ cwd: "/work", allowPermissions: true });
  const lines = liveScenario(2001, 2001);
  const refusal = lines.find((line) => (JSON.parse(line) as Row).method === undefined && promptId(JSON.parse(line) as Row) === 2002)!;
  assert.equal(agySteerRefused(JSON.parse(refusal) as Row), true);
  const run = replay(adapter, lines, { cancelFromElsewhere: true });
  assert.deepEqual(run.events, ["prompted 2001", "started by 2001", "cancel", "steered 2002", "ended by reply 2001", "re-sent 2002"]);
  assert.equal(run.written.filter((line) => promptId(JSON.parse(line) as Row) === 2002).length, 2);
  assert.equal(run.written.at(-1), run.written.at(-2), "the same prompt line is written again");
});

test("real agy 1.5.21 refusal while a permission is unanswered: the turn goes on, the steer is re-sent at its end", () => {
  const adapter = agyAcpAdapter({ cwd: "/work", allowPermissions: true });
  const lines = liveScenario(3001, 3001);
  const run = replay(adapter, lines);
  assert.deepEqual(run.events, ["prompted 3001", "started by 3001", "steered 3002", "ended by reply 3001", "re-sent 3002"]);
  const ending = lines.at(-1)!;
  const again = adapter.parseLine(ending);
  assert.deepEqual(again.filter((signal) => signal.kind === "respond"), [{ kind: "respond", lines: [run.written.at(-1)!] }], "reading the same reply line again yields the same re-send, so a failed write is retried");
  assert.deepEqual(adapter.parseLine(j({ jsonrpc: "2.0", id: 3002, result: { stopReason: "end_turn" } })).at(-1), { kind: "turn_ended" });
  assert.deepEqual(adapter.parseLine(j({ jsonrpc: "2.0", id: 3003, result: { stopReason: "end_turn" } })).filter((signal) => signal.kind === "respond"), [], "a later turn end re-sends nothing");
});

test("agy steer encoding: a probe or a fresh-turn message never counts as a written steer", () => {
  const adapter = agyAcpAdapter({ cwd: "/work", allowPermissions: true });
  const ctx = { sessionId: "s", turnId: null };
  assert.ok(adapter.encodeMessage("go", { ...ctx, messageId: 1, turnActive: false }));
  assert.equal(adapter.encodeMessage("fresh", { ...ctx, messageId: 2, turnActive: true, freshTurn: true }), null, "a message that needs its own turn waits for the turn end");
  assert.deepEqual(JSON.parse(adapter.encodeMessage("size check", { ...ctx, messageId: 2, turnActive: true, probe: true })!), {
    jsonrpc: "2.0", id: 1002, method: "session/prompt", params: { sessionId: "s", prompt: [{ type: "text", text: "size check" }] },
  });
  assert.deepEqual(adapter.parseLine(j({ jsonrpc: "2.0", id: 1001, result: { stopReason: "end_turn" } })).at(-1), { kind: "turn_ended" }, "the probe wrote nothing, so the only prompt's reply ends the turn");
});

test("agy steer encoding: the reply text kept for agy's error replies survives a probe and restarts at a steer", () => {
  const adapter = agyAcpAdapter({ cwd: "/work", allowPermissions: true });
  const ctx = { sessionId: "s", turnId: null };
  const chunk = (text: string) => adapter.parseLine(j({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "s", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } } }));
  const envelope = "⚠️ RESOURCE_EXHAUSTED (code 429): You have exhausted your capacity on this model.";
  adapter.encodeMessage("go", { ...ctx, messageId: 1, turnActive: false });
  chunk(envelope);
  adapter.encodeMessage("queued", { ...ctx, messageId: 2, turnActive: true, probe: true });
  const limited = adapter.parseLine(j({ jsonrpc: "2.0", id: 1001, result: { stopReason: "end_turn" } }));
  assert.equal(stopReason(limited), "rate_limited");

  adapter.encodeMessage("go", { ...ctx, messageId: 3, turnActive: false });
  chunk("Starting.");
  adapter.encodeMessage("steer", { ...ctx, messageId: 4, turnActive: true });
  assert.deepEqual(adapter.parseLine(j({ jsonrpc: "2.0", id: 1003, result: { stopReason: "end_turn" } })), []);
  chunk(envelope);
  const steered = adapter.parseLine(j({ jsonrpc: "2.0", id: 1004, result: { stopReason: "end_turn" } }));
  assert.equal(stopReason(steered), "rate_limited");
});

test("agy steers in a row: each earlier prompt's reply is passed over until the last one answers", () => {
  const adapter = agyAcpAdapter({ cwd: "/work", allowPermissions: true });
  const ctx = { sessionId: "s", turnId: null };
  adapter.encodeMessage("go", { ...ctx, messageId: 1, turnActive: false });
  adapter.encodeMessage("first steer", { ...ctx, messageId: 2, turnActive: true });
  assert.deepEqual(adapter.parseLine(j({ jsonrpc: "2.0", id: 1001, result: { stopReason: "end_turn" } })), []);
  adapter.encodeMessage("second steer", { ...ctx, messageId: 3, turnActive: true });
  assert.deepEqual(adapter.parseLine(j({ jsonrpc: "2.0", id: 1002, result: { stopReason: "end_turn" } })), []);
  assert.deepEqual(adapter.parseLine(j({ jsonrpc: "2.0", id: 1003, result: { stopReason: "end_turn" } })).at(-1), { kind: "turn_ended" });
});

test("agy steer that was encoded but never reached agy cannot hold the turn open past the next answered prompt", () => {
  const adapter = agyAcpAdapter({ cwd: "/work", allowPermissions: true });
  const ctx = { sessionId: "s", turnId: null };
  adapter.encodeMessage("go", { ...ctx, messageId: 1, turnActive: false });
  adapter.encodeMessage("lost on the way", { ...ctx, messageId: 2, turnActive: true });
  assert.deepEqual(adapter.parseLine(j({ jsonrpc: "2.0", id: 1001, result: { stopReason: "end_turn" } })), []);
  adapter.encodeMessage("next", { ...ctx, messageId: 3, turnActive: true });
  assert.deepEqual(adapter.parseLine(j({ jsonrpc: "2.0", id: 1003, result: { stopReason: "end_turn" } })).at(-1), { kind: "turn_ended" });
  assert.deepEqual(adapter.parseLine(j({ jsonrpc: "2.0", id: 1004, result: { stopReason: "end_turn" } })).at(-1), { kind: "turn_ended" });
});

test("agy steer: a prompt that ends any other way than end_turn ends the turn even with a steer on its way", () => {
  const ctx = { sessionId: "s", turnId: null };
  for (const reply of [{ result: { stopReason: "cancelled" } }, { result: { stopReason: "refusal" } }, { error: { code: -32000, message: "Authentication required" } }]) {
    const adapter = agyAcpAdapter({ cwd: "/work", allowPermissions: true });
    adapter.encodeMessage("go", { ...ctx, messageId: 1, turnActive: false });
    adapter.encodeMessage("steer", { ...ctx, messageId: 2, turnActive: true });
    assert.equal(adapter.parseLine(j({ jsonrpc: "2.0", id: 1001, ...reply })).at(-1)?.kind, "turn_ended", j(reply));
    assert.deepEqual(adapter.parseLine(j({ jsonrpc: "2.0", id: 1002, result: { stopReason: "end_turn" } })).at(-1), { kind: "turn_ended" });
  }
});

test("agy steer refusals: both of agy's 'running prompt' refusals are recognised, other prompt errors are not; an unknown prompt's refusal ends nothing", () => {
  assert.equal(agySteerRefused({ id: 1, error: { code: -32603, message: CANCEL_REFUSAL } }), true);
  assert.equal(agySteerRefused({ id: 1, error: { code: -32603, message: PERMISSION_REFUSAL } }), true);
  assert.equal(agySteerRefused({ id: 1, error: { code: -32603, message: "Can't add this prompt to session s: the session was closed or reopened; send this prompt again after reopening it" } }), false);
  assert.equal(agySteerRefused({ id: 1, error: { code: -32000, message: "Authentication required" } }), false);
  assert.equal(agySteerRefused({ id: 1, result: { stopReason: "end_turn" } }), false);
  const adapter = agyAcpAdapter({ cwd: "/work", allowPermissions: true });
  assert.deepEqual(adapter.parseLine(j({ jsonrpc: "2.0", id: 1009, error: { code: -32603, message: PERMISSION_REFUSAL } })), []);
});

test("agy steer: after a cancel the adapter sent, mail is encoded again once the cancelled prompt answers or the turn is known over", () => {
  const ctx = { sessionId: "s", turnId: null };
  const adapter = agyAcpAdapter({ cwd: "/work", allowPermissions: true });
  adapter.encodeMessage("go", { ...ctx, messageId: 1, turnActive: false });
  assert.ok(adapter.encodeInterrupt!(ctx));
  assert.equal(adapter.encodeMessage("now", { ...ctx, messageId: 2, turnActive: true }), null);
  assert.equal(adapter.encodeMessage("now", { ...ctx, messageId: 2, turnActive: true, probe: true }), null);
  assert.deepEqual(adapter.parseLine(j({ jsonrpc: "2.0", id: 1001, result: { stopReason: "cancelled" } })), [{ kind: "turn_ended" }]);
  assert.ok(adapter.encodeMessage("now", { ...ctx, messageId: 2, turnActive: true }));

  const idle = agyAcpAdapter({ cwd: "/work", allowPermissions: true });
  assert.ok(idle.encodeInterrupt!(ctx));
  assert.ok(idle.encodeMessage("after", { ...ctx, messageId: 3, turnActive: false }));
  assert.ok(idle.encodeMessage("steer", { ...ctx, messageId: 4, turnActive: true }));
});

test("agy keeps a bounded record of prompts awaiting an answer", () => {
  const ctx = { sessionId: "s", turnId: null };
  const adapter = agyAcpAdapter({ cwd: "/work", allowPermissions: true });
  for (let messageId = 1; messageId <= AGY_OPEN_PROMPT_LIMIT + 5; messageId++) adapter.encodeMessage("x", { ...ctx, messageId, turnActive: true });
  const last = 1000 + AGY_OPEN_PROMPT_LIMIT + 5;
  assert.deepEqual(adapter.parseLine(j({ jsonrpc: "2.0", id: last, result: { stopReason: "end_turn" } })).at(-1), { kind: "turn_ended" });
});

function projected(lines: string[]): TranscriptProjectedEvent[] {
  const projector = checkpointVerifiedProjector("agy");
  return [...lines.flatMap((line) => projector.pushLine(line)), ...projector.flush()];
}

function shown(events: TranscriptProjectedEvent[]): string[] {
  return events.flatMap((event) => event.kind === "message" ? [`${event.role}:${event.text}`]
    : event.kind === "tool_call" ? [`tool:${event.name}`]
      : event.kind === "turn_start" || event.kind === "turn_end" || event.kind === "token_usage" || event.kind === "interrupt" ? [event.kind] : []);
}

test("real agy 1.5.21 steer projects as one turn: the steer is a user message inside it, shown once, before the step it changed", () => {
  const events = projected(liveScenario(1001, 1002));
  const kinds = shown(events).filter((entry) => !entry.startsWith("system:") && !entry.startsWith("assistant:"));
  assert.deepEqual(kinds, [
    "turn_start",
    "user:Run these shell commands one at a time, each as its own separate command tool call, waiting for each to finish before starting the next: `sleep 4; echo step-1`, `sleep 4; echo step-2`, `sleep 4; echo step-3`, `sleep 4; echo step-4`. Do not combine them. When all are done, reply with the single word DONE.",
    "tool:sleep 4; echo step-1",
    "user:New instruction while you work: before your next step, run the shell command `echo steer-received` as its own tool call, then continue the remaining steps, and make your final reply the word PINEAPPLE instead of DONE.",
    "token_usage",
    "tool:echo steer-received",
    "tool:sleep 4; echo step-2",
    "tool:sleep 4; echo step-3",
    "tool:sleep 4; echo step-4",
    "token_usage",
    "turn_end",
  ]);
  assert.equal(shown(events).at(-3), "assistant:PINEAPPLE");
  assert.equal(shown(events).some((entry) => entry.startsWith("system:agy error")), false);
  const usage = events.flatMap((event) => event.kind === "token_usage" ? [event.usage] : []);
  assert.deepEqual(usage, [
    { input: 9970, output: 197, cacheRead: 0, cacheWrite: 0, reasoning: 148, total: 10167 },
    { input: 11402, output: 396, cacheRead: 42467, cacheWrite: 0, reasoning: 202, total: 54265 },
  ], "the early reply's usage and the steer's usage are both reported");
  assert.deepEqual(events.flatMap((event) => event.kind === "token_usage" ? [event.providerTurnId] : []), ["agy-prompt-1001", "agy-prompt-1002"], "each is named by its prompt, so a tally adds them instead of taking the larger");
  assert.deepEqual(events.at(-1), { kind: "turn_end", ts: null, finishReason: "end_turn" });
});

test("real agy 1.5.21 refused steer projects without an agy error: a note where agy refused it, the message once, its turn when it is sent again", () => {
  const lines = liveScenario(3001, 3001);
  const steer = lines.find((line) => (JSON.parse(line) as Row).method === "session/prompt" && promptId(JSON.parse(line) as Row) === 3002)!;
  const events = projected([
    ...lines,
    steer,
    j({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "f1217ea9-28bd-4f59-969a-974d94634bdc", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "DONE PINEAPPLE" } } } }),
    j({ jsonrpc: "2.0", id: 3002, result: { stopReason: "end_turn", usage: { inputTokens: 5, outputTokens: 2, totalTokens: 7 } } }),
  ]);
  const entries = shown(events).filter((entry) => !entry.startsWith("system:Permission"));
  assert.deepEqual(entries, [
    "turn_start",
    "user:Run the shell command `echo permission-probe > probe.txt` as a tool call, then reply with the single word DONE.",
    "tool:echo permission-probe > probe.txt",
    "user:Also end your reply with the word PINEAPPLE.",
    `system:${AGY_STEER_HELD_TEXT}`,
    "assistant:DONE",
    "token_usage",
    "turn_end",
    "turn_start",
    "assistant:DONE PINEAPPLE",
    "token_usage",
    "turn_end",
  ]);
  assert.equal(events.some((event) => event.kind === "turn_end" && event.interrupted === true), false, "a refusal is not an interrupted turn");
});

test("real agy 1.5.21 cancel projects the refused prompt as held, the cancelled turn as interrupted and the next prompt as its own turn", () => {
  const entries = shown(projected(liveScenario(2001, 2003))).filter((entry) => !entry.startsWith("system:Permission") && !entry.startsWith("tool:"));
  assert.deepEqual(entries, [
    "turn_start",
    "user:Run these shell commands one at a time, each as its own separate command tool call, waiting for each to finish before starting the next: `sleep 4; echo step-1`, `sleep 4; echo step-2`, `sleep 4; echo step-3`. Do not combine them. When all are done, reply with the single word DONE.",
    "user:Reply with the single word AFTERCANCEL.",
    `system:${AGY_STEER_HELD_TEXT}`,
    "token_usage",
    "interrupt",
    "turn_end",
    "turn_start",
    "user:Reply with the single word SETTLED.",
    "assistant:SETTLED",
    "token_usage",
    "turn_end",
  ]);
});

test("agy projection: a prompt left open by a process that died does not make the next process's first prompt a steer", () => {
  const prompt = (id: number, text: string) => j({ jsonrpc: "2.0", id, method: "session/prompt", params: { sessionId: "s", prompt: [{ type: "text", text }] } });
  const initialize = j({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: 1 } });
  const events = projected([initialize, prompt(1001, "cut off"), initialize, prompt(1002, "after restart"), j({ jsonrpc: "2.0", id: 1002, result: { stopReason: "end_turn" } })]);
  assert.deepEqual(shown(events), ["turn_start", "user:cut off", "turn_start", "user:after restart", "turn_end"]);
});

test("agy checkpoints: prompts awaiting an answer are kept only while there are any, restore mid-steer, and stay bounded", () => {
  const prompt = (id: number, text: string) => j({ jsonrpc: "2.0", id, method: "session/prompt", params: { sessionId: "s", prompt: [{ type: "text", text }] } });
  const answered = (id: number) => j({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  const acpState = (projector: ReturnType<typeof createTranscriptProjector>) => (projector.checkpoint().state as { acp: Record<string, unknown> }).acp;
  const projector = createTranscriptProjector("agy");
  projector.pushLine(prompt(1001, "go"));
  projector.pushLine(prompt(1002, "steer"));
  projector.pushLine(j({ jsonrpc: "2.0", id: 1003, method: "session/prompt", params: { sessionId: "s", prompt: [{ type: "text", text: "refused" }] } }));
  projector.pushLine(j({ jsonrpc: "2.0", id: 1003, error: { code: -32603, message: PERMISSION_REFUSAL } }));
  assert.deepEqual([acpState(projector).turnPrompts, acpState(projector).refusedPrompts], [[1001, 1002], [1003]]);
  const restored = restoreTranscriptProjector("agy", JSON.parse(j(projector.checkpoint())));
  assert.equal(restored.ok, true);
  if (!restored.ok) return;
  assert.deepEqual(restored.projector.pushLine(answered(1001)), [], "after a restore the early reply is still passed over");
  assert.deepEqual(restored.projector.pushLine(answered(1002)).map((event) => event.kind), ["turn_end"]);
  assert.deepEqual(restored.projector.pushLine(prompt(1003, "refused")).map((event) => event.kind), ["turn_start"], "the re-sent message is not shown twice");
  restored.projector.pushLine(answered(1003));
  const settled = acpState(restored.projector);
  assert.equal("turnPrompts" in settled || "refusedPrompts" in settled, false, "a settled session's checkpoint has the shape it had before steering");
  assert.equal(isAgyCheckpointState(restored.projector.checkpoint().state), true);

  const base = projector.checkpoint().state as { acp: Record<string, unknown> };
  for (const bad of [[], [1.5], [1001, 1001], Array.from({ length: AGY_ACP_PROMPT_LIMIT + 1 }, (_, i) => 2000 + i), "1001"]) {
    assert.equal(isAgyCheckpointState({ ...base, acp: { ...base.acp, turnPrompts: bad } }), false, j(bad));
  }
  const many = createTranscriptProjector("agy");
  for (let id = 1; id <= AGY_ACP_PROMPT_LIMIT + 5; id++) many.pushLine(prompt(1000 + id, "x"));
  assert.equal((acpState(many).turnPrompts as number[]).length, AGY_ACP_PROMPT_LIMIT);
  assert.equal(isAgyCheckpointState(many.checkpoint().state), true);
});
