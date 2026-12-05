import { formatRelativeTime } from "../../cli/src/style.ts";
import { line, span, type Frame, type Line, type Style } from "./term.ts";
import type { Attention, RosterEntry } from "./roster.ts";
import { CLIENT_NAME } from "./name.ts";
import { cellWidth, clipCells, padCells } from "./text.ts";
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
  ["g/G, Home/End", "first or last session"],
  ["PgUp/PgDn", "move half a page (also Ctrl-B/Ctrl-F, Ctrl-U/Ctrl-D)"],
  ["Enter", "open it"],
  ["1-9", "open the session with that number"],
  ["/", "filter by name, handle, agent, folder or question; Esc clears"],
  ["Tab, Shift-Tab", "switch view: All, Needs you, Working"],
  ["Ctrl-N", "choose the next session that needs you"],
  ["n", "new session, like the chosen one (or /new inside a session)"],
  ["?, F1", "these keys"],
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

export interface Columns {
  name: number;
  agent: number;
  numbered: boolean;
}

const AGE = "UPDATED";
const ECHOES: Readonly<Partial<Record<Attention, string>>> = { waiting: "waiting for you", blocked: "blocked" };

function handleTag(entry: RosterEntry): string {
  const handle = entry.handle ? shown(entry.handle) : "";
  if (!handle || shown(entry.name).toLowerCase().split(/[^a-z0-9]+/).includes(handle.toLowerCase())) return "";
  return ` (${handle})`;
}

export function tableColumns(entries: readonly RosterEntry[], numbered = false): Columns {
  const widest = (texts: string[], least: number, most: number): number => Math.max(least, Math.min(most, Math.max(0, ...texts.map(cellWidth))));
  return {
    name: widest(entries.map((entry) => `${shown(entry.name)}${handleTag(entry)}`), 7, 36),
    agent: widest(entries.map((entry) => shown(entry.agent)), 5, 10),
    numbered,
  };
}

const ageCell = (text: string): string => " ".repeat(Math.max(0, AGE.length - cellWidth(text))) + text;

export function tableHeader(columns: Columns): Line {
  return line(`${columns.numbered ? "    " : "  "}${padCells("STATE", 9)}  ${padCells("SESSION", columns.name)}  ${padCells("AGENT", columns.agent)}  ${AGE}  WHY`, "dim");
}

export function tableRow(entry: RosterEntry, columns: Columns, now: number, selected: boolean, number = "", note = ""): Line {
  const age = ageCell(entry.lastOutputAt === null ? "—" : formatRelativeTime(entry.lastOutputAt, now));
  const asked = entry.question ? `“${shown(entry.question.text)}”` : "";
  const reason = entry.reason === ECHOES[entry.attention] ? "" : entry.reason ?? "";
  const why = [note, asked || reason].filter(Boolean).join(" · ");
  const tag = handleTag(entry);
  const name = clipCells(shown(entry.name), Math.max(4, columns.name - cellWidth(tag)));
  return [
    selected ? span("> ", "you") : span("  "),
    ...(columns.numbered ? [span(padCells(number, 2), selected ? "bold" : "dim")] : []),
    span(padCells(WORDS[entry.attention], 9), MARKS[entry.attention] ?? (selected ? "bold" : undefined)),
    span("  "),
    span(name, selected ? "inverse" : undefined),
    span(padCells(tag, columns.name - cellWidth(name)), selected ? undefined : "dim"),
    span(`  ${padCells(shown(entry.agent), columns.agent)}  ${age}  `, selected ? undefined : "dim"),
    span(why),
  ];
}

export function filterLine(query: string, count: string): Line {
  return [span("  / ", "cyan"), query.length > 0 ? span(shown(query)) : span(" type to filter by name, handle, agent, folder or question", "dim"), span(`   ${count}`, "dim")];
}

export function listFrame(model: ListModel, rows: number, columns: number): Frame {
  const out: Line[] = [];
  const waiting = model.total.filter(needsYou).length;
  const tabs = LIST_TABS.flatMap((tab, index) => [...(index > 0 ? [span(" · ", "dim")] : []), tab === model.tab ? span(TAB_NAMES[tab], "bold") : span(TAB_NAMES[tab], "dim")]);
  out.push([span(CLIENT_NAME, "title"), span(`  ${model.total.length} sessions`), ...(waiting > 0 ? [span(", "), span(`${waiting} need you`, "warn")] : []), span("    "), ...tabs]);
  for (const banner of model.banners) for (const text of wrapText(banner, columns)) out.push(line(text, "yellow"));
  let cursor: Frame["cursor"] = null;
  if (model.filter !== null) {
    cursor = { row: out.length, col: Math.min(columns - 1, 4 + cellWidth(shown(model.filter))) };
    out.push(filterLine(model.filter, `${model.entries.length} of ${inTab(model.total, model.tab).length}`), []);
  } else out.push([]);
  const numbered = model.filter === null;
  const table = tableColumns(model.entries, numbered);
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
  out.push(tableHeader(table));
  const room = Math.max(1, rows - out.length - 2);
  const top = Math.max(0, Math.min(model.selected - Math.floor(room / 2), model.entries.length - room));
  model.entries.slice(top, top + room).forEach((entry, offset) => {
    const index = top + offset;
    out.push(tableRow(entry, table, model.now, index === model.selected, index < 9 ? `${index + 1}` : ""));
  });
  if (model.entries.length === 0) out.push(line(model.filter ? "  No session matches. Esc clears the filter." : model.total.length === 0 ? "  No active sessions." : `  No sessions in ${TAB_NAMES[model.tab]}. Tab switches the view.`));
  while (out.length < rows - 1) out.push([]);
  out.length = rows - 1;
  const hint = model.filter !== null
    ? ["type to filter", "↑/↓ choose", "Enter open", "Esc clear"]
    : ["↑/↓ choose", "Enter open", "/ filter", "Tab view", "Ctrl-N needs you", "n new", "? keys", "q quit", "1-9 open"];
  out.push(line(model.note ?? fitHint(hint, columns), "dim"));
  return { lines: out, cursor };
}
