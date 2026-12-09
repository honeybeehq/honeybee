import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { agyAcpAdapter, agyQuestionFallbackText, agyQuestionInput, isAgyCheckpointState } from "../src/agy.ts";
import { lastAssistantText, turnsFromProjectedEvent, type TranscriptProjectedEvent } from "../src/transcript.ts";
import { checkpointVerifiedProjector } from "./checkpoint-helpers.ts";

type Row = Record<string, unknown>;
const j = (value: unknown): string => JSON.stringify(value);
const fixture = (name: string): string[] => readFileSync(new URL(`./fixtures/${name}.jsonl`, import.meta.url), "utf8").split("\n").filter((line) => line.length > 0);
const LIVE = fixture("agy-ask-question-live");
const LOGGED = fixture("agy-ask-question-logged");

function project(lines: readonly string[]): TranscriptProjectedEvent[] {
  const projector = checkpointVerifiedProjector("agy");
  return [...lines.flatMap((line) => projector.pushLine(line)), ...projector.flush()];
}

function update(row: Row): string {
  return j({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "s", update: row } });
}

const chunk = (text: string): string => update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
const ASKED = { questions: [{ is_multi_select: false, options: ["(Recommended) Red", "Blue"], question: "Which colour?" }] };
const ASKED_TEXT = "\nWhich colour?\n- [1] (Recommended) Red\n- [2] Blue\n";
const ask = (callId = "call_1", status = "pending"): string => update({ sessionUpdate: "tool_call", toolCallId: callId, name: "ask_question", args: ASKED, status, kind: "other", title: "Run ask_question", rawInput: ASKED });
const PROMPT = j({ jsonrpc: "2.0", id: 1001, method: "session/prompt", params: { sessionId: "s", prompt: [{ type: "text", text: "go" }] } });
const END = j({ jsonrpc: "2.0", id: 1001, result: { stopReason: "end_turn" } });

test("real agy 1.5.27: ask_question is a tool call and a fallback text, never a request, and the prompt ends with end_turn", () => {
  const rows = LIVE.map((line) => JSON.parse(line) as Row);
  assert.deepEqual(rows.filter((row) => typeof row.method === "string" && row.id !== undefined && !String(row.method).startsWith("session/prompt") && row.method !== "initialize" && row.method !== "session/new"), [], "agy asks the client nothing");
  const asked = rows.findIndex((row) => ((row.params as { update?: Row } | undefined)?.update)?.name === "ask_question");
  assert.equal(((rows[asked + 1]!.params as { update: Row }).update).sessionUpdate, "agent_message_chunk");
  assert.deepEqual({ id: rows[asked + 2]!.id, stopReason: (rows[asked + 2]!.result as Row).stopReason }, { id: 1001, stopReason: "end_turn" });
  const adapter = agyAcpAdapter({ cwd: "/work", allowPermissions: true });
  const signals = LIVE.slice(asked, asked + 3).map((line) => adapter.parseLine(line).map((signal) => signal.kind));
  assert.deepEqual(signals.slice(0, 2), [["turn_started"], ["turn_started"]]);
  assert.equal(signals[2]!.at(-1), "turn_ended");
  assert.equal(signals.flat().includes("respond"), false, "nothing is written back for the question");
});

test("real agy 1.5.27: the question projects as one structured tool call, its fallback text is tagged, and the next prompt closes it", () => {
  const events = project(LIVE);
  const shape = events.filter((event) => event.kind !== "token_usage" && event.kind !== "thinking");
  assert.deepEqual(shape, [
    { kind: "turn_start", ts: null },
    { kind: "message", ts: null, role: "user", text: (JSON.parse(LIVE[4]!) as { params: { prompt: Array<{ text: string }> } }).params.prompt[0]!.text },
    {
      kind: "tool_call", ts: null, callId: "call_4851785678979089462", name: "ask_question",
      input: { questions: [
        { question: "Which colour?", multiSelect: false, options: [{ label: "Red", recommended: true }, { label: "Blue" }] },
        { question: "Which size?", multiSelect: false, options: [{ label: "Small" }, { label: "Large", recommended: true }] },
      ] },
    },
    { kind: "message", ts: null, role: "assistant", text: "\nWhich colour?\n- [1] (Recommended) Red\n- [2] Blue\n\nWhich size?\n- [1] Small\n- [2] (Recommended) Large\n", fallbackForCallId: "call_4851785678979089462" },
    { kind: "turn_end", ts: null, finishReason: "end_turn" },
    { kind: "turn_start", ts: null },
    { kind: "message", ts: null, role: "user", text: "Which colour?\n2: Blue\n\nWhich size?\n2: (Recommended) Large" },
    { kind: "tool_result", ts: null, callId: "call_4851785678979089462", name: "ask_question", isError: false },
    { kind: "message", ts: null, role: "assistant", text: "CHOSEN Blue Large" },
    { kind: "turn_end", ts: null, finishReason: "end_turn" },
  ]);
});

test("logged agy session lines: in_progress call, pending update, fallback text and end_turn project as one question", () => {
  const events = project(LOGGED);
  assert.deepEqual(events.map((event) => event.kind), ["tool_call", "message", "token_usage", "turn_end"]);
  const call = events[0]!;
  const fallback = events[1]!;
  assert.ok(call.kind === "tool_call" && fallback.kind === "message");
  assert.equal(call.name, "ask_question");
  const input = call.input as { questions: Array<{ question: string; multiSelect: boolean; options: Array<{ label: string; recommended?: true }> }> };
  assert.deepEqual(input.questions.map((asked) => [asked.question, asked.multiSelect, asked.options.length, asked.options.map((option) => option.recommended === true)]), [
    ["What order should we run Moves 1, 2, and 3 in?", false, 3, [true, false, false]],
    ["For B8 (hardcoded Tailscale host) and the dead WallPanel reply input (AGENTS.md requires consent before removing capabilities):", false, 3, [true, false, false]],
    ["How wide should Move 1's first pass be?", false, 2, [true, false]],
  ]);
  assert.equal(input.questions.flatMap((asked) => asked.options).some((option) => /recommended/i.test(option.label)), false, "the mark is a flag, not label text");
  assert.equal(input.questions[0]!.options[0]!.label, "Move 2 (P0/security) → Move 1 (pane↔agent spec + build) → Move 3 (perf)");
  assert.equal(fallback.fallbackForCallId, call.callId);
  assert.equal(fallback.text, ((JSON.parse(LOGGED[2]!) as { params: { update: { content: { text: string } } } }).params.update.content.text), "the text is agy's, unchanged");
  assert.equal(lastAssistantText(events.flatMap(turnsFromProjectedEvent)), fallback.text, "a text reader still sees the question");
});

test("the fallback text is recognised across chunk boundaries and text after it stays an ordinary message", () => {
  const events = project([PROMPT, chunk("Two calls first."), ask(), chunk(ASKED_TEXT.slice(0, 9)), chunk(ASKED_TEXT.slice(9, 30)), chunk(`${ASKED_TEXT.slice(30)}Pick one.`), END]);
  assert.deepEqual(events.filter((event) => event.kind === "message").slice(1), [
    { kind: "message", ts: null, role: "assistant", text: "Two calls first." },
    { kind: "message", ts: null, role: "assistant", text: ASKED_TEXT, fallbackForCallId: "call_1" },
    { kind: "message", ts: null, role: "assistant", text: "Pick one." },
  ]);
});

test("text after the question that is not agy's rendering of it is never tagged or lost", () => {
  for (const [name, lines, text] of [
    ["different text", [chunk("I asked you a question.")], "I asked you a question."],
    ["diverges after a matching start", [chunk(ASKED_TEXT.slice(0, 12)), chunk("- [1] Green\n")], `${ASKED_TEXT.slice(0, 12)}- [1] Green\n`],
    ["turn ends inside the rendering", [chunk(ASKED_TEXT.slice(0, 12))], ASKED_TEXT.slice(0, 12)],
  ] as const) {
    const messages = project([PROMPT, ask(), ...lines, END]).filter((event) => event.kind === "message" && event.role === "assistant");
    assert.deepEqual(messages, [{ kind: "message", ts: null, role: "assistant", text }], name);
  }
  const flushed = checkpointVerifiedProjector("agy");
  for (const line of [PROMPT, ask(), chunk(ASKED_TEXT.slice(0, 12))]) flushed.pushLine(line);
  assert.deepEqual(flushed.flush(), [{ kind: "message", ts: null, role: "assistant", text: ASKED_TEXT.slice(0, 12) }], "a held start is shown at end of log");
});

test("a repeated update of the same question emits nothing, and a second question is tagged with its own call", () => {
  const events = project([PROMPT, ask("call_1", "in_progress"), ask("call_1", "pending").replace('"tool_call"', '"tool_call_update"'), chunk(ASKED_TEXT), END, PROMPT.replace("1001", "1002"), ask("call_2"), chunk(ASKED_TEXT), END.replace("1001", "1002")]);
  assert.deepEqual(events.flatMap((event) => event.kind === "tool_call" ? [event.callId] : event.kind === "message" && event.fallbackForCallId ? [`text:${event.fallbackForCallId}`] : []), ["call_1", "text:call_1", "call_2", "text:call_2"]);
});

test("an ask_question whose arguments are not the known shape projects as the plain tool call it was", () => {
  const odd = { questions: [{ question: "Which?", options: [{ label: "A" }] }] };
  const events = project([PROMPT, update({ sessionUpdate: "tool_call", toolCallId: "c", name: "ask_question", status: "pending", title: "Run ask_question", rawInput: odd }), chunk("\nWhich?\n- [1] A\n"), END]);
  assert.deepEqual(events.slice(2, 4), [
    { kind: "tool_call", ts: null, callId: "c", name: "Run ask_question", input: odd },
    { kind: "message", ts: null, role: "assistant", text: "\nWhich?\n- [1] A\n" },
  ]);
  assert.equal(agyQuestionInput(odd), undefined);
  assert.equal(agyQuestionInput({ questions: [] }), undefined);
  assert.equal(agyQuestionInput({ questions: [{ question: " ", options: [] }] }), undefined);
});

test("question input: the recommended mark is read from either end of the option and multi-select is carried", () => {
  assert.deepEqual(agyQuestionInput({ questions: [{ question: "Which?", is_multi_select: true, options: ["A (recommended)", "(Recommended)", "B"] }, { question: "Why?" }] }), {
    questions: [
      { question: "Which?", multiSelect: true, options: [{ label: "A", recommended: true }, { label: "(Recommended)" }, { label: "B" }] },
      { question: "Why?", multiSelect: false, options: [] },
    ],
  });
  assert.equal(agyQuestionFallbackText({ questions: [{ question: "Which?", options: ["A", "B"] }, { question: "Why?" }] }), "\nWhich?\n- [1] A\n- [2] B\n\nWhy?\n");
});

test("the pending question is an optional checkpoint field: absent when none is open, validated when present", () => {
  const projector = checkpointVerifiedProjector("agy");
  projector.pushLine(PROMPT);
  assert.equal(Object.hasOwn((projector.checkpoint().state as { acp: Row }).acp, "question"), false);
  projector.pushLine(ask());
  const state = projector.checkpoint().state as { acp: Row };
  assert.deepEqual(state.acp.question, { callId: "call_1", text: ASKED_TEXT, held: "" });
  assert.equal(isAgyCheckpointState(state), true);
  assert.equal(isAgyCheckpointState({ ...state, acp: { ...state.acp, question: { callId: "call_1", text: 1, held: "" } } }), false);
  projector.pushLine(chunk(ASKED_TEXT));
  assert.equal(Object.hasOwn((projector.checkpoint().state as { acp: Row }).acp, "question"), false);
});
