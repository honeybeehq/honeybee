import { formatRelativeTime } from "../../cli/src/style.ts";
import { line, span, type Frame, type Line, type Style } from "./term.ts";
import type { Attention, RosterEntry } from "./roster.ts";
import { CLIENT_NAME } from "./name.ts";
import { cellWidth, padCells } from "./text.ts";
import { clean, wrapText } from "./transcriptView.ts";
import { SESSION_KEYS, fitHint, keyLines, type KeyHelp } from "./sessionView.ts";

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

export type ListTab = "all" | "needs" | "working";

export const LIST_TABS: readonly ListTab[] = ["all", "needs", "working"];

const TAB_NAMES: Readonly<Record<ListTab, string>> = { all: "All", needs: "Needs you", working: "Working" };

export interface ListModel {
  entries: RosterEntry[];
  total: readonly RosterEntry[];
  tab: ListTab;
  filter: string | null;
  selected: number;
  banners: string[];
  now: number;
  note: string | null;
  help?: boolean;
}

export const LIST_KEYS: KeyHelp = [
  ["↑/↓ or j/k", "choose a session"],
  ["Enter", "open it"],
  ["1-9", "open the session with that number"],
  ["/", "filter by name, handle, agent, folder or question; Esc clears"],
  ["Tab", "switch view: All, Needs you, Working"],
  ["Ctrl-N", "choose the next session that needs you"],
  ["n", "new session, like the chosen one (or /new inside a session)"],
  ["?", "these keys"],
  ["q, Ctrl-C", "quit"],
];

export function needsYou(entry: RosterEntry): boolean {
  return entry.attention === "question" || entry.attention === "blocked" || entry.attention === "waiting";
}

export function inTab(entries: readonly RosterEntry[], tab: ListTab): RosterEntry[] {
  if (tab === "needs") return entries.filter(needsYou);
  if (tab === "working") return entries.filter((entry) => entry.attention === "working");
  return [...entries];
}

export function filterEntries(entries: readonly RosterEntry[], query: string): RosterEntry[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter((term) => term.length > 0);
  if (terms.length === 0) return [...entries];
  return entries.filter((entry) => {
    const bee = entry.view.bee;
    const haystack = [entry.name, entry.handle ?? "", entry.beeId, entry.agent, WORDS[entry.attention], entry.reason ?? "", entry.question?.text ?? "", bee?.cwd ?? ""].join(" ").toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

export function nextNeedingYou(entries: readonly RosterEntry[], from: number): number | null {
  for (let step = 1; step <= entries.length; step += 1) {
    const index = (Math.max(-1, from) + step) % entries.length;
    if (needsYou(entries[index]!)) return index;
  }
  return null;
}

const shown = (text: string): string => clean(text).replace(/\s+/g, " ");

export function nameColumn(entries: readonly RosterEntry[]): number {
  return Math.max(8, Math.min(32, Math.max(0, ...entries.map((entry) => cellWidth(shown(entry.name))))));
}

export function tableHeader(nameWidth: number): Line {
  return line(`    ${padCells("STATE", 10)} ${padCells("SESSION", nameWidth)} ${padCells("ID", 9)} ${padCells("AGENT", 7)} ${padCells("OUTPUT", 9)} WHY`, "dim");
}

export function tableRow(entry: RosterEntry, nameWidth: number, now: number, selected: boolean, number = "  ", note = ""): Line {
  const age = entry.lastOutputAt === null ? "—" : formatRelativeTime(entry.lastOutputAt, now);
  const why = [note, entry.question ? `“${shown(entry.question.text)}”` : entry.reason ?? ""].filter(Boolean).join(" · ");
  const cells = ` ${padCells(shown(entry.name), nameWidth)} ${padCells(shown(entry.handle ?? entry.beeId.slice(0, 8)), 9)} ${padCells(shown(entry.agent), 7)} ${padCells(age, 9)} `;
  if (selected) return line(`> ${number}${padCells(WORDS[entry.attention], 10)}${cells}${why}`, "inverse");
  return [span("  "), span(number, "dim"), span(padCells(WORDS[entry.attention], 10), MARKS[entry.attention]), span(cells), span(why, "dim")];
}

export function listFrame(model: ListModel, rows: number, columns: number): Frame {
  const out: Line[] = [];
  const waiting = model.total.filter(needsYou).length;
  const tabs = LIST_TABS.flatMap((tab, index) => [...(index > 0 ? [span(" · ", "dim")] : []), tab === model.tab ? span(TAB_NAMES[tab], "bold") : span(TAB_NAMES[tab], "dim")]);
  out.push([span(CLIENT_NAME, "title"), span(`  ${model.total.length} sessions`), ...(waiting > 0 ? [span(", "), span(`${waiting} need you`, "yellow")] : []), span("    "), ...tabs]);
  for (const banner of model.banners) for (const text of wrapText(banner, columns)) out.push(line(text, "yellow"));
  let cursor: Frame["cursor"] = null;
  if (model.filter !== null) {
    cursor = { row: out.length, col: Math.min(columns - 1, 4 + cellWidth(shown(model.filter))) };
    out.push([span("  / ", "cyan"), model.filter.length > 0 ? span(shown(model.filter)) : span("type to filter", "dim"), span(`   ${model.entries.length} of ${inTab(model.total, model.tab).length}`, "dim")]);
  } else out.push([]);
  const numbered = model.filter === null;
  const nameWidth = nameColumn(model.entries);
  if (model.help) {
    out.push(line("Keys in the list", "title"), ...keyLines(LIST_KEYS), []);
    if (out.length + SESSION_KEYS.length + 3 < rows) {
      out.push(line("Keys in a session", "title"), ...keyLines(SESSION_KEYS), []);
      out.push(line("/help inside a session lists its commands too.", "dim"));
    } else out.push(line(`Inside a session, /help lists its keys and commands; ${CLIENT_NAME} --help lists every key.`, "dim"));
    while (out.length < rows - 1) out.push([]);
    out.length = rows - 1;
    out.push(line("any key closes this", "dim"));
    return { lines: out, cursor: null };
  }
  out.push(tableHeader(nameWidth));
  const room = Math.max(1, rows - out.length - 2);
  const top = Math.max(0, Math.min(model.selected - Math.floor(room / 2), model.entries.length - room));
  model.entries.slice(top, top + room).forEach((entry, offset) => {
    const index = top + offset;
    out.push(tableRow(entry, nameWidth, model.now, index === model.selected, numbered && index < 9 ? `${index + 1} ` : "  "));
  });
  if (model.entries.length === 0) out.push(line(model.filter ? "  No session matches. Esc clears the filter." : model.total.length === 0 ? "  No active sessions." : `  No sessions in ${TAB_NAMES[model.tab]}. Tab switches the view.`, "dim"));
  while (out.length < rows - 1) out.push([]);
  out.length = rows - 1;
  const hint = model.filter !== null
    ? ["type to filter", "↑/↓ choose", "Enter open", "Esc clears"]
    : ["↑/↓ choose", "Enter open", "/ filter", "Tab view", "Ctrl-N needs you", "n new", "? keys", "q quit", "1-9 open"];
  out.push(line(model.note ?? fitHint(hint, columns), "dim"));
  return { lines: out, cursor };
}
