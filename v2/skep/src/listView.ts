import { bold, cyan, dim, formatRelativeTime, inverse, padCell, red, yellow } from "../../cli/src/style.ts";
import type { Frame } from "./term.ts";
import type { Attention, RosterEntry } from "./roster.ts";
import { CLIENT_NAME } from "./name.ts";
import { clean, wrapText } from "./transcriptView.ts";

const MARKS: Readonly<Record<Attention, (text: string) => string>> = {
  question: (text) => yellow(bold(text)),
  blocked: (text) => red(bold(text)),
  waiting: (text) => cyan(text),
  working: (text) => text,
  quiet: (text) => dim(text),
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
}

export function needsYou(entry: RosterEntry): boolean {
  return entry.attention === "question" || entry.attention === "blocked" || entry.attention === "waiting";
}

export function listFrame(model: ListModel, rows: number, columns: number): Frame {
  const lines: string[] = [];
  const waiting = model.entries.filter(needsYou).length;
  lines.push(`${bold(CLIENT_NAME)}  ${model.entries.length} sessions${waiting > 0 ? `, ${yellow(`${waiting} need you`)}` : ""}`);
  for (const banner of model.banners) for (const line of wrapText(banner, columns)) lines.push(yellow(line));
  lines.push("");
  const shown = (text: string): string => clean(text).replace(/\s+/g, " ");
  const nameWidth = Math.max(8, Math.min(32, Math.max(0, ...model.entries.map((entry) => shown(entry.name).length))));
  const header = `  ${padCell("STATE", 10)} ${padCell("SESSION", nameWidth)} ${padCell("ID", 9)} ${padCell("AGENT", 7)} ${padCell("OUTPUT", 9)} WHY`;
  lines.push(dim(header));
  const room = Math.max(1, rows - lines.length - 2);
  const top = Math.max(0, Math.min(model.selected - Math.floor(room / 2), model.entries.length - room));
  model.entries.slice(top, top + room).forEach((entry, offset) => {
    const index = top + offset;
    const state = MARKS[entry.attention](padCell(WORDS[entry.attention], 10));
    const age = entry.lastOutputAt === null ? "—" : formatRelativeTime(entry.lastOutputAt, model.now);
    const why = entry.question ? `“${shown(entry.question.text)}”` : entry.reason ?? "";
    const line = `${index === model.selected ? ">" : " "} ${state} ${padCell(shown(entry.name), nameWidth)} ${padCell(shown(entry.handle ?? entry.beeId.slice(0, 8)), 9)} ${padCell(shown(entry.agent), 7)} ${padCell(age, 9)} ${dim(why)}`;
    lines.push(index === model.selected ? inverse(line) : line);
  });
  if (model.entries.length === 0) lines.push(dim("  No active sessions."));
  while (lines.length < rows - 1) lines.push("");
  lines.length = rows - 1;
  lines.push(dim(model.note ?? "↑/↓ choose · Enter open · q quit"));
  return { lines, cursor: null };
}
