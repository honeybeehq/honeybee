import { closeSync, constants, fstatSync, openSync, readSync, realpathSync, statSync, watch, type FSWatcher } from "node:fs";
import { sep } from "node:path";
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

export const FIELD_MAX_CHARS = 256 * 1024;
export const MAX_LINE_BYTES = 32 * 1024 * 1024;
const BOUNDED_FIELDS = ["text", "output", "stdout", "stderr", "command", "detail"] as const;

export function boundText(value: string): string {
  return value.length <= FIELD_MAX_CHARS ? value : `${value.slice(0, FIELD_MAX_CHARS)}\n… ${value.length - FIELD_MAX_CHARS} more characters not kept by skep`;
}

export function lightEvents(events: TranscriptProjectedEvent[]): TranscriptProjectedEvent[] {
  return events.map((event) => {
    let out = event as Record<string, unknown>;
    for (const field of BOUNDED_FIELDS) {
      const value = out[field];
      if (typeof value === "string" && value.length > FIELD_MAX_CHARS) out = { ...out, [field]: boundText(value) };
    }
    if (event.kind === "tool_call" && event.input !== undefined && event.input !== null && typeof event.input === "object") {
      const json = JSON.stringify(event.input) ?? "";
      if (json.length > FIELD_MAX_CHARS) out = { ...out, input: boundText(json) };
    }
    if (event.kind === "tool_call" && typeof event.input === "string" && event.input.length > FIELD_MAX_CHARS) out = { ...out, input: boundText(event.input) };
    if (event.kind === "tool_result" && event.images?.length) out = { ...out, images: event.images.map((image) => ({ mimeType: image.mimeType, data: `${Math.round((image.data.length * 3) / 4)}` })) };
    if (event.kind === "file_edit" && Array.isArray(event.files) && event.files.some((file) => typeof file.diff === "string" && file.diff.length > FIELD_MAX_CHARS)) {
      out = { ...out, files: event.files.map((file) => (typeof file.diff === "string" ? { ...file, diff: boundText(file.diff) } : file)) };
    }
    return out as TranscriptProjectedEvent;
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
  private pieces: Buffer[] = [];
  private pieceBytes = 0;
  private skipping: boolean;
  private readonly identity: string;
  private readonly projector: TranscriptProjector;
  private fd: number | null;
  skippedLongLines = 0;
  readonly path: string;

  constructor(start: TailStart, fd: number = regularOrThrow(start.path)) {
    this.path = start.path;
    this.offset = start.byteOffset;
    this.lineNo = start.lineNo;
    this.projector = start.projector;
    this.skipping = start.skipped;
    this.fd = fd;
    const stat = fstatSync(fd);
    this.identity = `${stat.dev}:${stat.ino}`;
  }

  close(): void {
    if (this.fd !== null) closeSync(this.fd);
    this.fd = null;
  }

  get position(): number {
    return this.offset;
  }

  read(): Row[] | "shrunk" {
    const fd = this.fd;
    if (fd === null) return "shrunk";
    const stat = fstatSync(fd);
    let current: string | null = null;
    try {
      const named = statSync(this.path);
      current = `${named.dev}:${named.ino}`;
    } catch {
      current = null;
    }
    if (stat.size < this.offset || current !== this.identity) return "shrunk";
    const rows: Row[] = [];
    if (stat.size === this.offset) return rows;
    {
      const chunk = Buffer.alloc(Math.min(READ_CHUNK, stat.size - this.offset));
      while (this.offset < stat.size) {
        const count = readSync(fd, chunk, 0, Math.min(chunk.length, stat.size - this.offset), this.offset);
        if (count === 0) break;
        this.offset += count;
        const piece = chunk.subarray(0, count);
        let at = 0;
        for (let newline = piece.indexOf(10, at); newline !== -1; newline = piece.indexOf(10, at)) {
          const tail = piece.subarray(at, newline);
          if (this.skipping) {
            this.skipping = false;
          } else {
            const whole = this.pieces.length === 0 ? tail : Buffer.concat([...this.pieces, tail]);
            this.take(whole, rows);
          }
          this.pieces = [];
          this.pieceBytes = 0;
          at = newline + 1;
        }
        if (this.skipping || at >= piece.length) continue;
        const rest = Buffer.from(piece.subarray(at));
        this.pieceBytes += rest.length;
        if (this.pieceBytes > MAX_LINE_BYTES) {
          this.pieces = [];
          this.pieceBytes = 0;
          this.skipping = true;
          this.skippedLongLines += 1;
          this.lineNo = Math.max(this.lineNo, 0) + 1;
          continue;
        }
        this.pieces.push(rest);
      }
    }
    return rows;
  }

  private take(raw: Buffer, rows: Row[]): void {
    const text = raw.toString("utf8").replace(/\r$/, "");
    if (text.trim().length === 0) return;
    this.lineNo = Math.max(this.lineNo, 0) + 1;
    const events = this.projector.pushLine(text);
    if (events.length > 0) rows.push({ line: this.lineNo, events: lightEvents(events) });
  }
}

export const SAFE_OPEN_FLAGS = constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW;

export function openRegular(path: string): number | "not_regular" {
  const fd = openSync(path, SAFE_OPEN_FLAGS);
  try {
    if (!fstatSync(fd).isFile()) {
      closeSync(fd);
      return "not_regular";
    }
    return fd;
  } catch (error) {
    closeSync(fd);
    throw error;
  }
}

export function openInside(path: string, folder: string | null): { fd: number; size: number } | "outside" | "not_regular" {
  let real: string | null = null;
  if (folder !== null) {
    real = realpathSync(path);
    if (!insideFolder(real, folder)) return "outside";
  }
  const fd = openRegular(real ?? path);
  if (fd === "not_regular") return "not_regular";
  try {
    const opened = fstatSync(fd);
    if (real !== null) {
      const named = statSync(real);
      if (named.dev !== opened.dev || named.ino !== opened.ino) {
        closeSync(fd);
        return "outside";
      }
    }
    return { fd, size: opened.size };
  } catch (error) {
    closeSync(fd);
    throw error;
  }
}

class OutsideError extends Error {}

class NotRegularError extends Error {}

function regularOrThrow(path: string): number {
  const fd = openRegular(path);
  if (fd === "not_regular") throw new NotRegularError(`${path} is not a regular file`);
  return fd;
}

export function insideFolder(path: string, folder: string): boolean {
  try {
    const real = realpathSync(path);
    const root = realpathSync(folder);
    return real.startsWith(root.endsWith(sep) ? root : root + sep);
  } catch {
    return false;
  }
}

export class TranscriptFeed {
  private segments: TranscriptSegmentObjectRow[] = [];
  private storeRoot: string | null = null;
  private tail: LogTail | null = null;
  /** The session has a log path but has not written the file yet (a session just started); open again once it has. */
  awaitingLog = false;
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
  private readonly dataDir: string | null;

  constructor(beeId: string, harness: string, link: Requester, listener: FeedListener, fallbackRoot: string, dataDir: string | null = null) {
    this.dataDir = dataDir;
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
    const read = this.readSegments(this.segments);
    const rows = read.rows;
    this.stopFollow();
    this.tail = null;
    let note: string | null = read.note;
    this.awaitingLog = false;
    if (sessionLogPath) {
      try {
        const opened = openInside(sessionLogPath, this.dataDir);
        if (opened === "outside") throw new OutsideError();
        if (opened === "not_regular") throw new NotRegularError();
        const start = tailStart(this.harness, sessionLogPath, page.cursor, opened.size);
        if (start.skipped) note = "Honeybee has not cut this session's first turn yet; showing its last 8 MiB.";
        this.tail = new LogTail(start, opened.fd);
        const tailRows = this.tail.read();
        const last = rows.at(-1)?.line ?? 0;
        if (tailRows !== "shrunk") for (const row of tailRows) if (row.line > last) rows.push(row);
        if (this.tail.skippedLongLines > 0) note = `${this.tail.skippedLongLines} log line${this.tail.skippedLongLines === 1 ? " was" : "s were"} over 32 MiB and skipped.`;
      } catch (error) {
        this.awaitingLog = (error as NodeJS.ErrnoException | null)?.code === "ENOENT";
        note = this.awaitingLog ? "The session has not written its log yet; its transcript shows here as soon as it does." : error instanceof OutsideError ? "This session's log is outside Honeybee's data folder, so skep does not read it; showing what Honeybee has cut." : error instanceof NotRegularError ? "This session's log is not a plain file, so skep does not read it; showing what Honeybee has cut." : "The session log is not readable from here; showing what Honeybee has cut.";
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
      const read = this.readSegments(page.segments);
      if (read.note) this.listener.note(read.note);
      this.listener.rows(read.rows, "prepend");
      return true;
    } finally {
      this.olderLoading = false;
    }
  }

  close(): void {
    this.closed = true;
    this.stopFollow();
  }

  private readSegments(segments: TranscriptSegmentObjectRow[]): { rows: Row[]; note: string | null } {
    const objects = createDirectoryTranscriptObjectStore(this.storeRoot ?? this.fallbackRoot);
    const rows: Row[] = [];
    let missing = 0;
    let broken = 0;
    for (const segment of segments) {
      let blob: Buffer | null;
      try {
        blob = objects.read(segment.projectedRef);
      } catch {
        blob = null;
      }
      if (!blob) {
        missing += 1;
        continue;
      }
      try {
        for (const row of decodeSegmentRows(blob)) rows.push(row);
      } catch {
        broken += 1;
      }
    }
    const parts = [missing > 0 ? `${missing} part${missing === 1 ? " is" : "s are"} missing from Honeybee's store` : "", broken > 0 ? `${broken} part${broken === 1 ? " could" : "s could"} not be read` : ""].filter(Boolean);
    return { rows, note: parts.length > 0 ? `Some history is not shown: ${parts.join(" and ")}.` : null };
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
    this.tail?.close();
    this.watcher?.close();
    this.watcher = null;
    if (this.poll) clearInterval(this.poll);
    this.poll = null;
    if (this.gap) clearTimeout(this.gap);
    this.gap = null;
  }
}
