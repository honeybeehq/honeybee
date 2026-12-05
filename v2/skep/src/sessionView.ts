import { line, ownSpan, span, type Frame, type Line, type Span } from "./term.ts";
import { cellWidth, padCells } from "./text.ts";
import { wrapText } from "./transcriptView.ts";

export function fitHint(parts: readonly string[], width: number): string {
  let out = "";
  for (const part of parts) {
    const next = out === "" ? part : `${out} · ${part}`;
    if (cellWidth(next) > width) break;
    out = next;
  }
  return out;
}

export type KeyHelp = readonly (readonly [string, string])[];

export const KEY_COLUMN = 17;

export const SESSION_KEYS: KeyHelp = [
  ["Esc, Ctrl-L", "back to the list; Esc first closes a view; your draft waits"],
  ["PgUp/PgDn", "scroll a page; PgUp loads earlier history"],
  ["Ctrl-B/Ctrl-F", "scroll half a page up or down"],
  ["Alt-↑/Alt-↓", "scroll three lines; so does the mouse wheel"],
  ["End, Ctrl-G", "follow the newest output"],
  ["Ctrl-P", "switch to another session (or /sessions)"],
  ["Ctrl-N", "open the next session that needs you"],
  ["Ctrl-X Ctrl-X", "interrupt the turn (or /interrupt)"],
  ["Ctrl-X Ctrl-E", "write the message in $EDITOR"],
  ["Ctrl-O", "show everything in full, or previews again"],
  ["Tab", "cycle urgency: next, now, when idle"],
  ["Ctrl-C", "clear the message or close a view; on an empty one, twice quits"],
  ["Ctrl-V", "paste a clipboard image; image paths attach too"],
  ["F1", "these keys and commands (or /help)"],
];

export const COMPOSER_KEYS: KeyHelp = [
  ["Enter", "send; Shift-Enter or Alt-Enter adds a line"],
  ["↑/↓", "move between lines; on an empty message, earlier sends"],
  ["Alt-←/Alt-→", "move a word; Ctrl-A/Ctrl-E or Home/End: line start, end"],
  ["Ctrl-W, Alt-⌫", "delete the word before; Alt-D the word after"],
  ["Ctrl-U/Ctrl-K", "delete to the line start or end; Ctrl-Y puts it back"],
  ["Ctrl-Z", "undo the last edit, even a clear"],
  ["/ or @", "complete a command or a path; Tab or Enter picks, Esc hides"],
  ["Ctrl-X Ctrl-O", "open a collapsed paste into the message"],
];

export const SESSION_COMMANDS: KeyHelp = [
  ["/new [message]", "start a new session like this one"],
  ["/question", "show the open question; ↑/↓ and Enter pick an option"],
  ["/answer #<n>", "pick option n, or /answer <words>"],
  ["/cancel <n>", "cancel queued message n"],
  ["/resend <n>", "try send n again when it was not confirmed"],
  ["/take <n>", "put unconfirmed send n back in the composer"],
  ["/copy", "copy the last reply to the clipboard"],
  ["/back, /sessions", "back to the list, or switch sessions"],
  ["/stop, /archive", "stop or archive the session (type it twice)"],
  ["/revive", "start a stopped session again"],
  ["/mouse", "wheel off, so a plain drag selects text"],
  ["//text", "send a message that starts with a slash"],
];

export function keyText(keys: KeyHelp): string[] {
  return keys.map(([key, text]) => `  ${padCells(key, KEY_COLUMN)}${text}`);
}

export function keyLines(keys: KeyHelp): Line[] {
  return keys.map(([key, text]) => line(`  ${padCells(key, KEY_COLUMN)}${text}`));
}

export function sessionHelp(): Line[] {
  return [line("Keys", "title"), ...keyLines(SESSION_KEYS), [], line("Writing", "title"), ...keyLines(COMPOSER_KEYS), [], line("Commands", "title"), ...keyLines(SESSION_COMMANDS)];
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
  top?: boolean;
}

export const MIN_BODY_ROWS = 3;

export function sessionFrame(chrome: SessionChrome, body: TranscriptWindow, rows: number, columns = 80): Frame {
  const top: Line[] = [[span(chrome.title, "title"), span("  "), chrome.state], ...chrome.banners.flatMap((banner) => wrapText(banner, columns).map((text) => line(text, "yellow"))), []];
  const fixed = top.length + 1 + chrome.composer.length + 1;
  const stripRoom = Math.max(1, rows - fixed - MIN_BODY_ROWS);
  const strips = chrome.strips.length > stripRoom ? [line("  … more above · /help", "dim"), ...chrome.strips.slice(-(stripRoom - 1))] : chrome.strips;
  const bottom: Line[] = [...strips, [ownSpan("─".repeat(Math.max(4, columns)), "dim")], ...chrome.composer, line(chrome.hint, "dim")];
  const room = Math.max(1, rows - top.length - bottom.length);
  const end = Math.max(Math.min(body.lines.length, room), body.lines.length - body.scroll);
  const start = Math.max(0, end - room);
  const visible: Line[] = body.lines.slice(start, end);
  const out: Line[] = [...top];
  const marker = body.more === "older" ? "  ↑ PgUp for earlier history" : body.more === "start" ? "  — start of this session —" : "";
  if (body.top) {
    if (end < body.lines.length && visible.length > 1) visible[visible.length - 1] = line(`  ↓ ${body.lines.length - end + 1} more lines · PgDn`, "dim");
    out.push(...visible);
    for (let pad = visible.length; pad < room; pad += 1) out.push([]);
    const composerRow = out.length + strips.length + 1;
    out.push(...bottom);
    return { lines: out, cursor: chrome.composerCursor ? { row: composerRow + chrome.composerCursor.row, col: chrome.composerCursor.col } : null };
  }
  if (start === 0 && visible.length < room) {
    if (marker) out.push(line(marker, "dim"));
    out.push(...visible);
    for (let pad = visible.length + (marker ? 1 : 0); pad < room; pad += 1) out.push([]);
    const composerRow = out.length + strips.length + 1;
    out.push(...bottom);
    return { lines: out, cursor: chrome.composerCursor ? { row: composerRow + chrome.composerCursor.row, col: chrome.composerCursor.col } : null };
  }
  if (start === 0 && visible.length > 0 && marker) {
    visible[0] = line(marker, "dim");
  }
  out.push(...visible);
  if (body.scroll > 0) out[out.length - 1] = line(`  ↓ ${body.scroll} lines below · End to follow`, "cyan");
  const composerRow = out.length + strips.length + 1;
  out.push(...bottom);
  return { lines: out, cursor: chrome.composerCursor ? { row: composerRow + chrome.composerCursor.row, col: chrome.composerCursor.col } : null };
}

export function stateWord(view: { working: boolean; waitingForYou: boolean; blocked: boolean; flags: readonly string[] }, asked: boolean, permission = false): Span {
  if (asked) return span("asked you a question", "yellow");
  if (permission && view.working) return span("waiting for permission", "yellow");
  if (view.flags.length > 0 && view.blocked) return span(view.flags.join(", ").replaceAll("_", " "), "yellow");
  if (view.working) return span("working", "cyan");
  if (view.waitingForYou) return span("your turn", "cyan");
  return span("quiet", "dim");
}
