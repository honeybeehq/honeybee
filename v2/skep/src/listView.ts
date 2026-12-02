import { formatRelativeTime } from "../../cli/src/style.ts";
import { line, span, type Frame, type Line, type Style } from "./term.ts";
import type { Attention, RosterEntry } from "./roster.ts";
import { CLIENT_NAME } from "./name.ts";
import { cellWidth, padCells } from "./text.ts";
import { clean, wrapText } from "./transcriptView.ts";

const MARKS: Readonly<Record<Attention, Style | undefined>> = {
  question: "warn",
  blocked: "red",
  waiting: "cyan",
  working: undefined,
  quiet: "dim",
};

const WORDS: Readonly<Record<Attention, string>> = {
  question: "question",
  blocked: "blocked",
  waiting: "your turn",
  working: "working",
  quiet: "quiet",
};

export interface ListModel {
  entries: RosterEntry[];
  selected: number;
  banners: string[];
  now: number;
  note: string | null;
  help?: boolean;
}

export const LIST_KEYS: readonly string[] = [
  "↑/↓ or j/k  choose a session",
  "Enter       open it",
  "n           new session, like the chosen one (or /new inside a session)",
  "?           these keys",
  "q, Ctrl-C   quit",
];

export function needsYou(entry: RosterEntry): boolean {
  return entry.attention === "question" || entry.attention === "blocked" || entry.attention === "waiting";
}

const shown = (text: string): string => clean(text).replace(/\s+/g, " ");

export function listFrame(model: ListModel, rows: number, columns: number): Frame {
  const out: Line[] = [];
  const waiting = model.entries.filter(needsYou).length;
  out.push([span(CLIENT_NAME, "title"), span(`  ${model.entries.length} sessions`), ...(waiting > 0 ? [span(", "), span(`${waiting} need you`, "yellow")] : [])]);
  for (const banner of model.banners) for (const text of wrapText(banner, columns)) out.push(line(text, "yellow"));
  out.push([]);
  const nameWidth = Math.max(8, Math.min(32, Math.max(0, ...model.entries.map((entry) => cellWidth(shown(entry.name))))));
  out.push(line(`  ${padCells("STATE", 10)} ${padCells("SESSION", nameWidth)} ${padCells("ID", 9)} ${padCells("AGENT", 7)} ${padCells("OUTPUT", 9)} WHY`, "dim"));
  if (model.help) {
    out.push(line("Keys", "title"));
    for (const text of LIST_KEYS) out.push(line(`  ${text}`));
    out.push([]);
    out.push(line("Inside a session, /help lists its commands.", "dim"));
    while (out.length < rows - 1) out.push([]);
    out.length = rows - 1;
    out.push(line("any key closes this", "dim"));
    return { lines: out, cursor: null };
  }
  const room = Math.max(1, rows - out.length - 2);
  const top = Math.max(0, Math.min(model.selected - Math.floor(room / 2), model.entries.length - room));
  model.entries.slice(top, top + room).forEach((entry, offset) => {
    const index = top + offset;
    const age = entry.lastOutputAt === null ? "—" : formatRelativeTime(entry.lastOutputAt, model.now);
    const why = entry.question ? `“${shown(entry.question.text)}”` : entry.reason ?? "";
    const cells = ` ${padCells(shown(entry.name), nameWidth)} ${padCells(shown(entry.handle ?? entry.beeId.slice(0, 8)), 9)} ${padCells(shown(entry.agent), 7)} ${padCells(age, 9)} `;
    if (index === model.selected) out.push(line(`> ${padCells(WORDS[entry.attention], 10)}${cells}${why}`, "inverse"));
    else out.push([span("  "), span(padCells(WORDS[entry.attention], 10), MARKS[entry.attention]), span(cells), span(why, "dim")]);
  });
  if (model.entries.length === 0) out.push(line("  No active sessions.", "dim"));
  while (out.length < rows - 1) out.push([]);
  out.length = rows - 1;
  out.push(line(model.note ?? "↑/↓ choose · Enter open · n new · ? keys · q quit", "dim"));
  return { lines: out, cursor: null };
}
