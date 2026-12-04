import { formatRelativeTime } from "../../cli/src/style.ts";
import type { KeyEvent } from "./keys.ts";
import { filterEntries } from "./listView.ts";
import type { RosterEntry } from "./roster.ts";
import { line, span, type Line, type Style } from "./term.ts";
import { cellWidth, padCells } from "./text.ts";
import { clean } from "./transcriptView.ts";

export type SwitcherAction = { type: "close" } | { type: "open"; beeId: string } | { type: "changed" };

const MARKS: Readonly<Record<RosterEntry["attention"], Style | undefined>> = { question: "warn", blocked: "red", waiting: "cyan", working: undefined, quiet: "dim" };
const WORDS: Readonly<Record<RosterEntry["attention"], string>> = { question: "question", blocked: "blocked", waiting: "your turn", working: "working", quiet: "quiet" };

const shown = (text: string): string => clean(text).replace(/\s+/g, " ");

export class Switcher {
  query = "";
  selected: number;
  readonly current: string;

  constructor(current: string, entries: readonly RosterEntry[]) {
    this.current = current;
    this.selected = Math.max(0, entries.findIndex((entry) => entry.beeId !== current));
  }

  matches(entries: readonly RosterEntry[]): RosterEntry[] {
    return filterEntries(entries, this.query);
  }

  press(event: KeyEvent, entries: readonly RosterEntry[]): SwitcherAction {
    const count = this.matches(entries).length;
    if (event.type === "text" || event.type === "paste") {
      this.query += event.text.replace(/\s+/g, " ");
      this.selected = 0;
      return { type: "changed" };
    }
    switch (event.name) {
      case "escape":
      case "ctrl-c":
      case "ctrl-p":
        return { type: "close" };
      case "enter": {
        const picked = this.matches(entries)[this.selected];
        return picked && picked.beeId !== this.current ? { type: "open", beeId: picked.beeId } : { type: "close" };
      }
      case "up":
      case "wheel-up":
        this.selected = count === 0 ? 0 : (this.selected + count - 1) % count;
        return { type: "changed" };
      case "down":
      case "wheel-down":
        this.selected = count === 0 ? 0 : (this.selected + 1) % count;
        return { type: "changed" };
      case "backspace":
        this.query = this.query.slice(0, -1);
        this.selected = 0;
        return { type: "changed" };
      case "ctrl-u":
        this.query = "";
        this.selected = 0;
        return { type: "changed" };
      case "ctrl-w":
        this.query = this.query.replace(/\S+\s*$/, "");
        this.selected = 0;
        return { type: "changed" };
      default:
        return { type: "changed" };
    }
  }

  lines(entries: readonly RosterEntry[], now: number): { lines: Line[]; selectedLine: number } {
    const matches = this.matches(entries);
    const out: Line[] = [line("Switch session", "title"), [span("  › ", "cyan"), this.query.length > 0 ? span(shown(this.query)) : span("type to filter by name, handle, agent or folder", "dim")], []];
    if (matches.length === 0) out.push(line("  No session matches.", "dim"));
    const nameWidth = Math.max(8, Math.min(32, Math.max(0, ...matches.map((entry) => cellWidth(shown(entry.name))))));
    const selectedLine = out.length + Math.min(this.selected, Math.max(0, matches.length - 1));
    matches.forEach((entry, index) => {
      const age = entry.lastOutputAt === null ? "—" : formatRelativeTime(entry.lastOutputAt, now);
      const here = entry.beeId === this.current ? "here" : "";
      const why = entry.question ? `“${shown(entry.question.text)}”` : entry.reason ?? "";
      const cells = ` ${padCells(shown(entry.name), nameWidth)} ${padCells(here, 4)} ${padCells(shown(entry.handle ?? entry.beeId.slice(0, 8)), 9)} ${padCells(shown(entry.agent), 7)} ${padCells(age, 9)} `;
      if (index === this.selected) out.push(line(`> ${padCells(WORDS[entry.attention], 10)}${cells}${why}`, "inverse"));
      else out.push([span("  "), span(padCells(WORDS[entry.attention], 10), MARKS[entry.attention]), span(cells), span(why, "dim")]);
    });
    return { lines: out, selectedLine };
  }
}
