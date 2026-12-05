import type { KeyEvent } from "./keys.ts";
import { filterEntries, nameColumn, tableHeader, tableRow } from "./listView.ts";
import type { RosterEntry } from "./roster.ts";
import { fitHint } from "./sessionView.ts";
import { line, span, type Frame, type Line } from "./term.ts";
import { cellWidth } from "./text.ts";
import { clean } from "./transcriptView.ts";

export type SwitcherAction = { type: "close" } | { type: "open"; beeId: string } | { type: "changed" };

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

  frame(entries: readonly RosterEntry[], now: number, rows: number, columns: number, banners: readonly Line[] = []): Frame {
    const matches = this.matches(entries);
    const out: Line[] = [[span("Switch session", "title"), span(`  ${matches.length} of ${entries.length}`, "dim")], ...banners];
    const cursor = { row: out.length, col: Math.min(columns - 1, 4 + cellWidth(shown(this.query))) };
    out.push([span("  › ", "cyan"), this.query.length > 0 ? span(shown(this.query)) : span("type to filter by name, handle, agent or folder", "dim")], []);
    const nameWidth = nameColumn(matches);
    out.push(tableHeader(nameWidth));
    if (matches.length === 0) out.push(line("  No session matches. Backspace widens it, Esc closes.", "dim"));
    const room = Math.max(1, rows - out.length - 2);
    const selected = Math.min(this.selected, Math.max(0, matches.length - 1));
    const top = Math.max(0, Math.min(selected - Math.floor(room / 2), matches.length - room));
    matches.slice(top, top + room).forEach((entry, offset) => out.push(tableRow(entry, nameWidth, now, top + offset === selected, "  ", entry.beeId === this.current ? "this session" : "")));
    while (out.length < rows - 1) out.push([]);
    out.length = rows - 1;
    out.push(line(fitHint(["type to filter", "↑/↓ choose", "Enter open", "Esc close"], columns), "dim"));
    return { lines: out, cursor };
  }
}
