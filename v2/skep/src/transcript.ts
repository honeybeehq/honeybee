import { closeSync, openSync, readSync, statSync, watch, type FSWatcher } from "node:fs";
import type { TranscriptProjectedEvent, TranscriptProjector } from "../../adapters/src/transcript.ts";
import { createTranscriptProjector, restoreTranscriptProjector } from "../../adapters/src/transcripts.ts";
import { decodeProjectedSegment, decompressSegment, scanLogLines } from "../../core/src/transcriptSegment.ts";
import type { TranscriptSegmentCursorRow, TranscriptSegmentObjectRow } from "../../core/src/types.ts";
import type { TranscriptSegmentsResult } from "../../daemon/src/protocol.ts";
import { createDirectoryTranscriptObjectStore } from "../../daemon/src/transcriptObjectStore.ts";

export interface Row {
  line: number;
  events: TranscriptProjectedEvent[];
}

export interface Requester {
  request<T>(verb: "transcript.segments", params: Record<string, unknown>): Promise<T>;
}

export interface FeedListener {
  rows(rows: Row[], placement: "append" | "prepend" | "reset"): void;
  note(text: string | null): void;
}

export const OPEN_SEGMENTS = 6;
export const OLDER_SEGMENTS = 6;
export const NO_CURSOR_TAIL_BYTES = 8 * 1024 * 1024;
const READ_CHUNK = 4 * 1024 * 1024;
const FOLLOW_GAP_MS = 33;
const FOLLOW_POLL_MS = 500;

export function lightEvents(events: TranscriptProjectedEvent[]): TranscriptProjectedEvent[] {
  return events.map((event) => {
    if (event.kind !== "tool_result" || !event.images?.length) return event;
    return { ...event, images: event.images.map((image) => ({ mimeType: image.mimeType, data: `${Math.round((image.data.length * 3) / 4)}` })) };
  });
}

export function decodeSegmentRows(blob: Buffer): Row[] {
  return decodeProjectedSegment(decompressSegment(blob)).lines.map((line) => ({ line: line.line_no, events: lightEvents(JSON.parse(line.events) as TranscriptProjectedEvent[]) }));
}

export interface TailStart {
  path: string;
  byteOffset: number;
  lineNo: number;
  projector: TranscriptProjector;
  skipped: boolean;
}

export function tailStart(harness: string, path: string, cursor: TranscriptSegmentCursorRow | null, size: number): TailStart {
  if (cursor && cursor.path === path && cursor.byteOffset <= size) {
    if (cursor.byteOffset === 0) return { path, byteOffset: 0, lineNo: 0, projector: createTranscriptProjector(harness), skipped: false };
    if (cursor.projectorCheckpoint != null) {
      const restored = restoreTranscriptProjector(harness, cursor.projectorCheckpoint);
      if (restored.ok) return { path, byteOffset: cursor.byteOffset, lineNo: cursor.lineNo, projector: restored.projector, skipped: false };
    }
    return { path, byteOffset: cursor.byteOffset, lineNo: cursor.lineNo, projector: createTranscriptProjector(harness), skipped: false };
  }
  if (size <= NO_CURSOR_TAIL_BYTES) return { path, byteOffset: 0, lineNo: 0, projector: createTranscriptProjector(harness), skipped: false };
  return { path, byteOffset: size - NO_CURSOR_TAIL_BYTES, lineNo: -1, projector: createTranscriptProjector(harness), skipped: true };
}

export class LogTail {
  private offset: number;
  private lineNo: number;
  private remainder = Buffer.alloc(0);
  private readonly projector: TranscriptProjector;
  private alignToLine: boolean;
  readonly path: string;

  constructor(start: TailStart) {
    this.path = start.path;
    this.offset = start.byteOffset;
    this.lineNo = start.lineNo;
    this.projector = start.projector;
    this.alignToLine = start.skipped;
  }

  get position(): number {
    return this.offset;
  }

  read(): Row[] | "shrunk" {
    const size = statSync(this.path).size;
    if (size < this.offset) return "shrunk";
    const rows: Row[] = [];
    if (size === this.offset) return rows;
    const fd = openSync(this.path, "r");
    try {
      const chunk = Buffer.alloc(Math.min(READ_CHUNK, size - this.offset));
      while (this.offset < size) {
        const count = readSync(fd, chunk, 0, Math.min(chunk.length, size - this.offset), this.offset);
        if (count === 0) break;
        this.offset += count;
        let data = Buffer.concat([this.remainder, chunk.subarray(0, count)]);
        if (this.alignToLine) {
          const newline = data.indexOf(10);
          if (newline < 0) {
            this.remainder = Buffer.alloc(0);
            continue;
          }
          data = data.subarray(newline + 1);
          this.alignToLine = false;
        }
        const scan = scanLogLines(data, Math.max(this.lineNo, 0), 0);
        this.remainder = Buffer.from(data.subarray(scan.consumedBytes));
        for (const line of scan.lines) {
          this.lineNo = line.lineNo;
          const events = this.projector.pushLine(line.text);
          if (events.length > 0) rows.push({ line: line.lineNo, events: lightEvents(events) });
        }
      }
    } finally {
      closeSync(fd);
    }
    return rows;
  }
}

export class TranscriptFeed {
  private segments: TranscriptSegmentObjectRow[] = [];
  private storeRoot: string | null = null;
  private tail: LogTail | null = null;
  private watcher: FSWatcher | null = null;
  private poll: NodeJS.Timeout | null = null;
  private gap: NodeJS.Timeout | null = null;
  private closed = false;
  private olderLoading = false;
  historyStart: number | null = null;
  private readonly beeId: string;
  private readonly harness: string;
  private readonly link: Requester;
  private readonly listener: FeedListener;
  private readonly fallbackRoot: string;

  constructor(beeId: string, harness: string, link: Requester, listener: FeedListener, fallbackRoot: string) {
    this.beeId = beeId;
    this.harness = harness;
    this.link = link;
    this.listener = listener;
    this.fallbackRoot = fallbackRoot;
  }

  get hasOlder(): boolean {
    const first = this.segments[0];
    return first !== undefined && first.ordinal > 0 && (this.historyStart === null || first.firstLine > this.historyStart);
  }

  async open(sessionLogPath: string | null): Promise<void> {
    const page = await this.link.request<TranscriptSegmentsResult>("transcript.segments", { beeId: this.beeId, last: OPEN_SEGMENTS });
    this.storeRoot = page.store?.root ?? this.fallbackRoot;
    this.historyStart = page.historyStartLine;
    this.segments = [...page.segments];
    const rows = this.readSegments(this.segments);
    this.stopFollow();
    this.tail = null;
    let note: string | null = null;
    if (sessionLogPath) {
      try {
        const start = tailStart(this.harness, sessionLogPath, page.cursor, statSync(sessionLogPath).size);
        if (start.skipped) note = "Honeybee has not cut this session's first turn yet; showing its last 8 MiB.";
        this.tail = new LogTail(start);
        const tailRows = this.tail.read();
        if (tailRows !== "shrunk") rows.push(...tailRows.filter((row) => row.line > (rows.at(-1)?.line ?? 0)));
      } catch {
        note = "The session log is not readable from here; showing what Honeybee has cut.";
      }
    }
    this.listener.note(note);
    this.listener.rows(rows, "reset");
    if (this.tail) this.follow();
  }

  async older(): Promise<boolean> {
    const first = this.segments[0];
    if (!first || this.olderLoading || !this.hasOlder) return false;
    this.olderLoading = true;
    try {
      const page = await this.link.request<TranscriptSegmentsResult>("transcript.segments", { beeId: this.beeId, last: OLDER_SEGMENTS, beforeOrdinal: first.ordinal });
      if (page.segments.length === 0) return false;
      this.segments = [...page.segments, ...this.segments];
      this.listener.rows(this.readSegments(page.segments), "prepend");
      return true;
    } finally {
      this.olderLoading = false;
    }
  }

  close(): void {
    this.closed = true;
    this.stopFollow();
  }

  private readSegments(segments: TranscriptSegmentObjectRow[]): Row[] {
    const objects = createDirectoryTranscriptObjectStore(this.storeRoot ?? this.fallbackRoot);
    const rows: Row[] = [];
    for (const segment of segments) {
      const blob = objects.read(segment.projectedRef);
      if (!blob) continue;
      rows.push(...decodeSegmentRows(blob));
    }
    return rows;
  }

  private follow(): void {
    const tail = this.tail!;
    const poke = (): void => {
      if (this.gap || this.closed) return;
      this.gap = setTimeout(() => {
        this.gap = null;
        this.pump();
      }, FOLLOW_GAP_MS);
    };
    try {
      this.watcher = watch(tail.path, { persistent: false }, poke);
      this.watcher.on("error", () => undefined);
    } catch {
      this.watcher = null;
    }
    this.poll = setInterval(poke, FOLLOW_POLL_MS);
    this.poll.unref();
  }

  private pump(): void {
    if (!this.tail || this.closed) return;
    let rows: Row[] | "shrunk";
    try {
      rows = this.tail.read();
    } catch {
      return;
    }
    if (rows === "shrunk") {
      const path = this.tail.path;
      this.listener.note("The session log was replaced; reopening.");
      void this.open(path).catch(() => undefined);
      return;
    }
    if (rows.length > 0) this.listener.rows(rows, "append");
  }

  private stopFollow(): void {
    this.watcher?.close();
    this.watcher = null;
    if (this.poll) clearInterval(this.poll);
    this.poll = null;
    if (this.gap) clearTimeout(this.gap);
    this.gap = null;
  }
}
