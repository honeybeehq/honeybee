import { line, ownSpan, span, type Frame, type Line, type Span } from "./term.ts";
import { wrapText } from "./transcriptView.ts";

export function fitHint(parts: readonly string[], width: number): string {
  let out = "";
  for (const part of parts) {
    const next = out === "" ? part : `${out} · ${part}`;
    if (next.length > width) break;
    out = next;
  }
  return out;
}

export interface SessionChrome {
  title: string;
  state: Span;
  banners: string[];
  strips: Line[];
  composer: Line[];
  composerCursor: { row: number; col: number } | null;
  hint: string;
}

export interface TranscriptWindow {
  lines: readonly Line[];
  scroll: number;
  more: "older" | "start" | "none";
}

export const MIN_BODY_ROWS = 3;

export function sessionFrame(chrome: SessionChrome, body: TranscriptWindow, rows: number, columns = 80): Frame {
  const top: Line[] = [[span(chrome.title, "title"), span("  "), chrome.state], ...chrome.banners.flatMap((banner) => wrapText(banner, columns).map((text) => line(text, "yellow")))];
  const fixed = top.length + 1 + chrome.composer.length + 1;
  const stripRoom = Math.max(1, rows - fixed - MIN_BODY_ROWS);
  const strips = chrome.strips.length > stripRoom ? [line("  … more above · /help", "dim"), ...chrome.strips.slice(-(stripRoom - 1))] : chrome.strips;
  const bottom: Line[] = [...strips, [ownSpan("───", "dim")], ...chrome.composer, line(chrome.hint, "dim")];
  const room = Math.max(1, rows - top.length - bottom.length);
  const end = Math.max(Math.min(body.lines.length, room), body.lines.length - body.scroll);
  const start = Math.max(0, end - room);
  const visible: Line[] = body.lines.slice(start, end);
  const out: Line[] = [...top];
  const marker = body.more === "older" ? "  ↑ PgUp for earlier history" : body.more === "start" ? "  — start of this session —" : "";
  if (start === 0 && visible.length < room) {
    if (marker) out.push(line(marker, "dim"));
    for (let pad = visible.length + (marker ? 1 : 0); pad < room; pad += 1) out.push([]);
  } else if (start === 0 && visible.length > 0 && marker) {
    visible[0] = line(marker, "dim");
  }
  out.push(...visible);
  if (body.scroll > 0) out[out.length - 1] = line(` ${body.scroll} lines below · End to follow `, "inverse");
  const composerRow = out.length + strips.length + 1;
  out.push(...bottom);
  return { lines: out, cursor: chrome.composerCursor ? { row: composerRow + chrome.composerCursor.row, col: chrome.composerCursor.col } : null };
}

export function stateWord(view: { working: boolean; waitingForYou: boolean; blocked: boolean; flags: readonly string[] }, asked: boolean): Span {
  if (asked) return span("asked you a question", "yellow");
  if (view.flags.length > 0 && view.blocked) return span(view.flags.join(", ").replaceAll("_", " "), "yellow");
  if (view.working) return span("working", "cyan");
  if (view.waitingForYou) return span("your turn", "cyan");
  return span("quiet", "dim");
}
