import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createTranscriptProjector } from "../../adapters/src/transcripts.ts";
import { compressSegment, encodeProjectedSegment, lineDigest } from "../../core/src/transcriptSegment.ts";
import type { TranscriptSegmentCursorRow } from "../../core/src/types.ts";
import { LogTail, NO_CURSOR_TAIL_BYTES, decodeSegmentRows, tailStart } from "../src/transcript.ts";
import { eventLines, wrapText } from "../src/transcriptView.ts";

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
