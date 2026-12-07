import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { TranscriptProjectedEvent } from "../src/transcript.ts";
import { createTranscriptProjector, openTranscriptEvents, restoreTranscriptProjector } from "../src/transcripts.ts";
import { checkpointVerifiedProjector } from "./checkpoint-helpers.ts";

const fixture = (name: string): string[] =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8").split("\n").filter((line) => /\S/.test(line));

const AGY_STREAM = fixture("agy-acp-stream-live.jsonl");
const AGY_STEER = fixture("agy-acp-steer-live.jsonl");
const GROK_CHUNKS = fixture("grok-acp-chunks.jsonl");

interface Tick {
  line: number;
  published: TranscriptProjectedEvent[];
  open: TranscriptProjectedEvent[];
}

function replay(harness: string, lines: readonly string[]): Tick[] {
  const projector = checkpointVerifiedProjector(harness);
  return lines.map((text, index) => ({ line: index + 1, published: projector.pushLine(text), open: openTranscriptEvents(projector) }));
}

function textOf(events: readonly TranscriptProjectedEvent[]): string | undefined {
  const event = events[0];
  return event?.kind === "message" || event?.kind === "thinking" ? event.text : undefined;
}

function kindsOf(events: readonly TranscriptProjectedEvent[]): string[] {
  return events.map((event) => event.kind);
}

test("real agy 1.5.21 turn: the thought is readable from its first chunk, three lines before the tool call publishes it", () => {
  const ticks = replay("agy", AGY_STREAM);
  const at = (line: number): Tick => ticks[line - 1]!;

  assert.deepEqual(kindsOf(at(1).published), ["turn_start", "message"]);
  assert.deepEqual(at(1).open, []);

  assert.deepEqual(at(2).published, []);
  assert.deepEqual(kindsOf(at(2).open), ["thinking"]);
  assert.match(textOf(at(2).open)!, /^Test implementation constructs the daemon in-process/);

  assert.deepEqual(at(3).published, []);
  assert.ok(textOf(at(3).open)!.startsWith(textOf(at(2).open)!));
  assert.ok(textOf(at(3).open)!.length > textOf(at(2).open)!.length);

  assert.deepEqual(at(4).published, []);
  assert.deepEqual(at(4).open, at(3).open);

  assert.deepEqual(kindsOf(at(5).published), ["thinking", "tool_call"]);
  assert.deepEqual(at(5).published[0], at(3).open[0]);
  assert.deepEqual(at(5).open, []);
});

test("real agy 1.5.21 turn: the reply grows with each of its five chunks and is published once, by the line that ends the turn", () => {
  const ticks = replay("agy", AGY_STREAM);
  const reply = ticks.slice(10, 15);
  assert.deepEqual(reply.map((tick) => tick.line), [11, 12, 13, 14, 15]);
  assert.deepEqual(reply.map((tick) => tick.published), [[], [], [], [], []]);
  assert.deepEqual(reply.map((tick) => kindsOf(tick.open)), [["message"], ["message"], ["message"], ["message"], ["message"]]);
  assert.equal(textOf(reply[0]!.open), "Good news");
  for (let index = 1; index < reply.length; index++) {
    const before = textOf(reply[index - 1]!.open)!;
    const after = textOf(reply[index]!.open)!;
    assert.ok(after.startsWith(before) && after.length > before.length, `line ${reply[index]!.line} grows the reply`);
  }
  assert.match(textOf(reply[4]!.open)!, /publish the 0\.3\.5 Honeybee runtime\.$/);

  assert.deepEqual(ticks[15]!.published, []);
  assert.deepEqual(ticks[15]!.open, reply[4]!.open);

  const ended = ticks[16]!;
  assert.deepEqual(kindsOf(ended.published), ["message", "token_usage", "turn_end"]);
  assert.deepEqual(ended.published[0], reply[4]!.open[0]);
  assert.deepEqual(ended.open, []);

  const messages = ticks.flatMap((tick) => tick.published).filter((event) => event.kind === "message" && event.role === "assistant");
  assert.equal(messages.length, 1);
});

test("real agy 1.5.21 steer trace: each one-chunk thought is readable two lines before its tool call", () => {
  const ticks = replay("agy", AGY_STEER);
  assert.deepEqual(kindsOf(ticks[3]!.open), ["thinking"]);
  assert.deepEqual(ticks[3]!.published, []);
  assert.deepEqual(ticks[4]!.open, ticks[3]!.open);
  assert.deepEqual(ticks[5]!.published[0], ticks[3]!.open[0]);
  assert.deepEqual(kindsOf(ticks[5]!.published), ["thinking", "tool_call"]);
  assert.deepEqual(ticks[5]!.open, []);
});

test("real grok chunks: the reply grows token by token until the tool call publishes it", () => {
  const ticks = replay("grok", GROK_CHUNKS);
  const texts = ticks.slice(1, 13).map((tick) => textOf(tick.open));
  assert.equal(texts[0], "I'll");
  assert.equal(texts.at(-1), "I'll start by loading the Apiary architecture contract and calling live");
  for (let index = 1; index < texts.length; index++) assert.ok(texts[index]!.startsWith(texts[index - 1]!) && texts[index]!.length > texts[index - 1]!.length);
  assert.deepEqual(ticks[13]!.published[0], ticks[12]!.open[0]);
  assert.deepEqual(ticks[13]!.open, []);
});

test("open events are what flush would publish, and reading them changes neither the projection nor the checkpoint", () => {
  for (const [harness, lines] of [["agy", AGY_STREAM], ["agy", AGY_STEER], ["agy", fixture("agy-acp-live.jsonl")], ["grok", GROK_CHUNKS], ["grok", fixture("grok-acp-live.jsonl")]] as const) {
    const read = createTranscriptProjector(harness);
    const unread = createTranscriptProjector(harness);
    let open: TranscriptProjectedEvent[] = [];
    for (const [index, line] of lines.entries()) {
      const published = read.pushLine(line);
      assert.deepEqual(published, unread.pushLine(line), `${harness} line ${index + 1}`);
      const before = read.checkpoint();
      const next = openTranscriptEvents(read);
      assert.deepEqual(read.checkpoint(), before);
      const copy = restoreTranscriptProjector(harness, JSON.parse(JSON.stringify(before)));
      assert.equal(copy.ok, true);
      if (copy.ok) assert.deepEqual(next, copy.projector.flush());
      if (open.length > 0 && next.length === 0) assert.deepEqual(published.slice(0, open.length), open, `${harness} line ${index + 1} publishes what was open`);
      open = next;
    }
    assert.deepEqual(read.checkpoint(), unread.checkpoint());
    assert.deepEqual(read.flush(), unread.flush());
  }
});

test("a redacted or blank open chunk reads as flush would publish it", () => {
  const update = (value: unknown): string => JSON.stringify({ method: "session/update", params: { update: value } });
  const grok = createTranscriptProjector("grok");
  grok.pushLine(update({ sessionUpdate: "agent_message_chunk", content: { text: "  \n" } }));
  assert.deepEqual(openTranscriptEvents(grok), []);
  grok.pushLine(update({ sessionUpdate: "agent_thought_chunk", content: { type: "redacted_thinking" } }));
  assert.deepEqual(openTranscriptEvents(grok), [{ kind: "thinking", ts: null, redacted: true }]);
  grok.pushLine(update({ sessionUpdate: "user_message_chunk", content: { text: "typed by the operator" } }));
  assert.deepEqual(openTranscriptEvents(grok), [{ kind: "message", ts: null, role: "user", text: "typed by the operator" }]);
});

test("Claude, Codex, Kimi, Muse and Stub projectors have no open events", () => {
  const sources: Array<[string, string[]]> = [
    ["claude", fixture("claude-stream.jsonl")],
    ["codex", fixture("codex-hsr-min.jsonl")],
    ["kimi", GROK_CHUNKS],
    ["kimi", AGY_STREAM],
    ["muse", fixture("muse-echo-serve.jsonl")],
    ["muse", fixture("muse-schema-tools.jsonl")],
    ["stub", GROK_CHUNKS],
    ["some-new-harness", fixture("claude-stream.jsonl")],
  ];
  for (const [harness, lines] of sources) {
    const read = createTranscriptProjector(harness);
    const unread = createTranscriptProjector(harness);
    for (const [index, line] of lines.entries()) {
      assert.deepEqual(read.pushLine(line), unread.pushLine(line));
      assert.deepEqual(openTranscriptEvents(read), [], `${harness} line ${index + 1}`);
    }
    assert.deepEqual(read.checkpoint(), unread.checkpoint());
    assert.deepEqual(read.flush(), unread.flush());
  }
});
