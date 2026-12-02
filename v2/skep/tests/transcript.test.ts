import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { createTranscriptProjector } from "../../adapters/src/transcripts.ts";
import { compressSegment, encodeProjectedSegment, lineDigest } from "../../core/src/transcriptSegment.ts";
import type { TranscriptSegmentCursorRow } from "../../core/src/types.ts";
import { FIELD_MAX_CHARS, LogTail, MAX_LINE_BYTES, NO_CURSOR_TAIL_BYTES, TranscriptFeed, decodeSegmentRows, insideFolder, lightEvents, openInside, tailStart, type Row } from "../src/transcript.ts";
import { createDirectoryTranscriptObjectStore } from "../../daemon/src/transcriptObjectStore.ts";
import { TranscriptRenderer, clean, eventLines, wrapText } from "../src/transcriptView.ts";
import { lineText, type Line } from "../src/term.ts";

const user = (text: string): string => JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text }] } });
const assistant = (text: string): string => JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] } });

function cursor(path: string, byteOffset: number, lineNo: number, checkpoint: unknown = null): TranscriptSegmentCursorRow {
  return { beeId: "b", path, lineNo, byteOffset, epoch: null, projectorCheckpoint: checkpoint, tokenTally: null, updatedAt: 0 };
}

test("the tail starts at Honeybee's segment cursor, never at byte 0 of a cut log", () => {
  const projector = createTranscriptProjector("claude");
  const start = tailStart("claude", "/log", cursor("/log", 4096, 12, projector.checkpoint()), 10_000);
  assert.equal(start.byteOffset, 4096);
  assert.equal(start.lineNo, 12);
  assert.equal(start.skipped, false);
});

test("with no cursor, a large first turn opens on its last 8 MiB", () => {
  const start = tailStart("claude", "/log", null, NO_CURSOR_TAIL_BYTES * 3);
  assert.equal(start.byteOffset, NO_CURSOR_TAIL_BYTES * 2);
  assert.equal(start.skipped, true);
  assert.equal(tailStart("claude", "/log", null, 1000).byteOffset, 0);
  assert.equal(tailStart("claude", "/log", cursor("/other", 50, 2), 1000).byteOffset, 0);
});

test("the log tail numbers lines after the cursor, holds partial lines and reports a shrink", () => {
  const dir = mkdtempSync(join(tmpdir(), "skep-tail-"));
  const path = join(dir, "log.jsonl");
  const first = `${user("old")}\n`;
  const reply = assistant("hi there");
  writeFileSync(path, `${first}${user("hello")}\n${reply.slice(0, 20)}`);
  const tail = new LogTail(tailStart("claude", path, cursor(path, Buffer.byteLength(first), 1), 1_000_000));
  const rows = tail.read();
  assert.ok(Array.isArray(rows));
  assert.deepEqual(rows.map((row) => row.line), [2]);
  appendFileSync(path, `${reply.slice(20)}\n`);
  const more = tail.read();
  assert.ok(Array.isArray(more));
  assert.equal(more[0]?.line, 3);
  assert.deepEqual(more[0]?.events.map((event) => (event.kind === "message" ? event.text : event.kind)), ["hi there"]);
  writeFileSync(path, "");
  assert.equal(tail.read(), "shrunk");
});

test("a tail that starts mid-file skips to the next whole line", () => {
  const dir = mkdtempSync(join(tmpdir(), "skep-tail-"));
  const path = join(dir, "log.jsonl");
  const head = `${user("x".repeat(100))}\n`;
  writeFileSync(path, `${head}${user("whole")}\n`);
  const tail = new LogTail({ path, byteOffset: 10, lineNo: -1, projector: createTranscriptProjector("claude"), skipped: true });
  const rows = tail.read();
  assert.ok(Array.isArray(rows));
  assert.deepEqual(rows.flatMap((row) => row.events.flatMap((event) => (event.kind === "message" ? [event.text] : []))), ["whole"]);
});

test("segment blobs decode to rows and image bytes are dropped", () => {
  const events = [{ kind: "tool_result", ts: "2026-11-30T00:00:00.000Z", callId: "c", isError: false, images: [{ mimeType: "image/png", data: "A".repeat(4000) }] }];
  const blob = compressSegment(encodeProjectedSegment([{ line_no: 7, byte_offset: 0, raw_bytes: 1, raw_sha256: lineDigest("x"), observed_at: 0, harness: "claude", events: JSON.stringify(events) }], { beeId: "b", harness: "claude", projectionVersion: 8 }));
  const rows = decodeSegmentRows(blob);
  assert.equal(rows[0]?.line, 7);
  const result = rows[0]?.events[0];
  assert.ok(result?.kind === "tool_result");
  assert.equal(result.images?.[0]?.data, "3000");
});

test("text wraps by display width and keeps blank lines", () => {
  assert.deepEqual(wrapText("one two three\n\nfour", 7), ["one two", "three", "", "four"]);
  assert.deepEqual(wrapText("abcdefghij", 4), ["abcd", "efgh", "ij"]);
});

test("tool calls and shell commands render as one line each", () => {
  assert.equal(eventLines({ kind: "tool_call", ts: "t", callId: "c", name: "Bash", input: { command: "git status" } }, 80).length, 1);
  assert.equal(eventLines({ kind: "shell", ts: "t", callId: "c", status: "started", command: "ls -la" }, 80).length, 1);
  assert.deepEqual(eventLines({ kind: "token_usage", ts: "t", usage: {} } as never, 80), []);
});

const plain = (lines: Line[]): string[] => lines.map(lineText);

test("session text cannot drive the terminal", () => {
  assert.equal(clean("a\x1b[2J\x1b]0;title\x07b\x1b[31mc\x07\x00d\u200e\u200f\u061c"), "abcd");
  assert.equal(clean("x\r\ny\tz"), "x\ny  z");
});

test("wide and joined graphemes are never split when a word breaks", () => {
  const lines = wrapText("👨\u200d👩\u200d👧👨\u200d👩\u200d👧👨\u200d👩\u200d👧", 4);
  assert.ok(lines.every((line) => !line.startsWith("\u200d")));
  assert.equal(lines.join(""), "👨\u200d👩\u200d👧👨\u200d👩\u200d👧👨\u200d👩\u200d👧");
});

test("tool output shows a preview with a way to see all; failures show their end", () => {
  const output = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n");
  const renderer = new TranscriptRenderer({ width: 80, expanded: false });
  renderer.event({ kind: "tool_call", ts: "t", callId: "c1", name: "Read", input: { file_path: "/a.ts" } });
  const ok = plain(renderer.event({ kind: "tool_result", ts: "t", callId: "c1", isError: false, output }));
  assert.equal(ok[0], "    ✓ Read · 30 lines");
  assert.equal(ok[1], "      line 1");
  assert.match(ok.at(-1)!, /26 more lines · Ctrl-O shows all/);
  const failed = plain(renderer.event({ kind: "tool_result", ts: "t", callId: "c2", isError: true, output }));
  assert.match(failed[1]!, /22 earlier lines/);
  assert.equal(failed.at(-1), "      line 30");
  const all = plain(new TranscriptRenderer({ width: 80, expanded: true }).event({ kind: "tool_result", ts: "t", callId: "c1", isError: false, output }));
  assert.equal(all.length, 31);
});

test("a command seen only when it completes still shows what ran", () => {
  const lines = plain(new TranscriptRenderer({ width: 80, expanded: false }).event({ kind: "shell", ts: "t", callId: "e1", status: "completed", command: "npm test", exitCode: 1, stdout: "boom" }));
  assert.deepEqual(lines, ["  $ npm test", "    ✗ exit 1", "      boom"]);
  const renderer = new TranscriptRenderer({ width: 80, expanded: false });
  renderer.event({ kind: "shell", ts: "t", callId: "e2", status: "started", command: "ls" });
  assert.deepEqual(plain(renderer.event({ kind: "shell", ts: "t", callId: "e2", status: "completed", exitCode: 0 })), ["    ✓ done"]);
});

test("each new user turn starts with a rule", () => {
  const renderer = new TranscriptRenderer({ width: 10, expanded: false });
  const first = plain(renderer.event({ kind: "message", ts: "t", role: "user", text: "one" }));
  renderer.event({ kind: "message", ts: "t", role: "assistant", text: "reply" });
  const second = plain(renderer.event({ kind: "message", ts: "t", role: "user", text: "two" }));
  assert.equal(first[0], "› you");
  assert.equal(second[0], "─".repeat(10));
});

test("diffs show coloured lines with a way to see all", () => {
  const diff = ["--- a/x", "+++ b/x", ...Array.from({ length: 12 }, (_, i) => `+add ${i}`)].join("\n");
  const lines = plain(new TranscriptRenderer({ width: 80, expanded: false }).event({ kind: "file_edit", ts: "t", files: [{ path: "x", diff }] }));
  assert.equal(lines[0], "  ✎ x");
  assert.equal(new TranscriptRenderer({ width: 80, expanded: false }).safeEvent(new Proxy({ kind: "tool_call" }, { get: (target, key) => { if (key === "kind") return "tool_call"; throw new Error("bad"); } }) as never).length, 1);
  assert.match(lines.at(-1)!, /6 more lines/);
});

test("10: long fields are bounded when they enter skep", () => {
  const huge = "y".repeat(FIELD_MAX_CHARS + 100_000);
  const [event] = lightEvents([{ kind: "tool_result", ts: "t", callId: "c", isError: false, output: huge }]);
  assert.ok(event?.kind === "tool_result");
  assert.ok((event.output ?? "").length < huge.length);
  assert.match(event.output ?? "", /100000 more characters not kept/);
});

test("10: a single line over the limit is skipped and counted, and the next line still projects", () => {
  const dir = mkdtempSync(join(tmpdir(), "skep-tail-"));
  const path = join(dir, "log.jsonl");
  writeFileSync(path, "");
  const tail = new LogTail({ path, byteOffset: 0, lineNo: 0, projector: createTranscriptProjector("claude"), skipped: false });
  appendFileSync(path, Buffer.alloc(MAX_LINE_BYTES + 1024, 0x61));
  assert.deepEqual(tail.read(), []);
  appendFileSync(path, `\n${user("after the giant line")}\n`);
  const rows = tail.read();
  assert.ok(Array.isArray(rows));
  assert.equal(tail.skippedLongLines, 1);
  assert.deepEqual(rows.flatMap((row) => row.events.flatMap((event) => (event.kind === "message" ? [event.text] : []))), ["after the giant line"]);
});

test("11: a log replaced by another file of the same size is noticed", () => {
  const dir = mkdtempSync(join(tmpdir(), "skep-tail-"));
  const path = join(dir, "log.jsonl");
  writeFileSync(path, `${user("a")}\n`);
  const tail = new LogTail({ path, byteOffset: 0, lineNo: 0, projector: createTranscriptProjector("claude"), skipped: false });
  tail.read();
  const other = join(dir, "other.jsonl");
  writeFileSync(other, `${user("b")}\n${user("c")}\n`);
  renameSync(other, path);
  assert.equal(tail.read(), "shrunk");
});

test("11: a session log outside Honeybee's data folder is not read", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "skep-data-"));
  const outside = mkdtempSync(join(tmpdir(), "skep-elsewhere-"));
  mkdirSync(join(dataDir, "session-logs"));
  writeFileSync(join(dataDir, "session-logs", "a.jsonl"), "");
  writeFileSync(join(outside, "b.jsonl"), "");
  assert.equal(insideFolder(join(dataDir, "session-logs", "a.jsonl"), dataDir), true);
  assert.equal(insideFolder(join(outside, "b.jsonl"), dataDir), false);
  symlinkSync(join(outside, "b.jsonl"), join(dataDir, "session-logs", "link.jsonl"));
  assert.equal(insideFolder(join(dataDir, "session-logs", "link.jsonl"), dataDir), false);
});

test("11: missing and unreadable segments are said on screen, and the rest still shows", async () => {
  const root = mkdtempSync(join(tmpdir(), "skep-store-"));
  const good = compressSegment(encodeProjectedSegment([{ line_no: 3, byte_offset: 0, raw_bytes: 1, raw_sha256: lineDigest("x"), observed_at: 0, harness: "claude", events: JSON.stringify([{ kind: "message", ts: "t", role: "assistant", text: "kept" }]) }], { beeId: "b", harness: "claude", projectionVersion: 8 }));
  const store = createDirectoryTranscriptObjectStore(root);
  const goodRef = store.putBytes(good).ref;
  const badRef = store.putBytes(Buffer.from("not a segment")).ref;
  const notes: Array<string | null> = [];
  let shown: Row[] = [];
  const feed = new TranscriptFeed("b", "claude", { request: async () => ({ beeId: "b", segments: [{ ordinal: 0, projectedRef: goodRef }, { ordinal: 1, projectedRef: badRef }, { ordinal: 2, projectedRef: "0".repeat(64) }], store: { kind: "directory", root }, cursor: null, historyStartLine: 1 }) } as never, { rows: (rows) => { shown = rows; }, note: (text) => notes.push(text) }, root);
  await feed.open(null);
  assert.equal(shown.length, 1);
  assert.match(notes.at(-1) ?? "", /1 part is missing[\s\S]*1 part could not be read/);
});

test("10: a tool call's input is bounded too", () => {
  const [event] = lightEvents([{ kind: "tool_call", ts: "t", callId: "c", name: "Write", input: { file_path: "/a", content: "z".repeat(FIELD_MAX_CHARS + 50_000) } }]);
  assert.ok(event?.kind === "tool_call");
  assert.equal(typeof event.input, "string");
  assert.ok(String(event.input).length < FIELD_MAX_CHARS + 1000);
});

test("11: the log is opened once and checked through its handle; a link out of Honeybee's folder is refused", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "skep-data-"));
  const outside = mkdtempSync(join(tmpdir(), "skep-elsewhere-"));
  mkdirSync(join(dataDir, "logs"));
  writeFileSync(join(dataDir, "logs", "a.jsonl"), `${user("inside")}\n`);
  writeFileSync(join(outside, "b.jsonl"), `${user("outside")}\n`);
  symlinkSync(join(outside, "b.jsonl"), join(dataDir, "logs", "link.jsonl"));
  const opened = openInside(join(dataDir, "logs", "a.jsonl"), dataDir);
  assert.ok(opened !== "outside" && opened !== "not_regular");
  const tail = new LogTail({ path: join(dataDir, "logs", "a.jsonl"), byteOffset: 0, lineNo: 0, projector: createTranscriptProjector("claude"), skipped: false }, opened.fd);
  const rows = tail.read();
  assert.ok(Array.isArray(rows) && rows.length === 1);
  tail.close();
  assert.equal(openInside(join(dataDir, "logs", "link.jsonl"), dataDir), "outside");
});

test("1: a log replaced by a FIFO with no writer is refused at once instead of freezing skep", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "skep-data-"));
  const fifo = join(dataDir, "log.jsonl");
  execFileSync("mkfifo", [fifo]);
  const started = Date.now();
  assert.equal(openInside(fifo, dataDir), "not_regular");
  assert.equal(openInside(fifo, null), "not_regular");
  assert.ok(Date.now() - started < 1000);
  assert.throws(() => new LogTail({ path: fifo, byteOffset: 0, lineNo: 0, projector: createTranscriptProjector("claude"), skipped: false }), /not a regular file/);
});

test("1: a path outside the data folder is refused before it is opened", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "skep-data-"));
  const outside = mkdtempSync(join(tmpdir(), "skep-elsewhere-"));
  const fifo = join(outside, "trap");
  execFileSync("mkfifo", [fifo]);
  assert.equal(openInside(fifo, dataDir), "outside");
});

test("a session that has not written its log yet says so and is marked to open again; once the file exists it reads", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "skep-data-"));
  mkdirSync(join(dataDir, "logs"));
  const path = join(dataDir, "logs", "new.jsonl");
  const notes: Array<string | null> = [];
  let shown: Row[] = [];
  const link = { request: async () => ({ beeId: "b", segments: [], store: null, cursor: null, historyStartLine: null }) };
  const feed = new TranscriptFeed("b", "claude", link as never, { rows: (rows) => { shown = rows; }, note: (text) => notes.push(text) }, dataDir, dataDir);
  await feed.open(path);
  assert.equal(feed.awaitingLog, true);
  assert.match(notes.at(-1) ?? "", /has not written its log yet/);
  writeFileSync(path, `${user("first")}\n`);
  await feed.open(path);
  assert.equal(feed.awaitingLog, false);
  assert.equal(notes.at(-1), null);
  assert.equal(shown.length, 1);
  feed.close();
});
