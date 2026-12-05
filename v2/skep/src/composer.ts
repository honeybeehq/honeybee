import { cellWidth, graphemeList, sanitizeText } from "./text.ts";
import type { KeyEvent } from "./keys.ts";
import type { ImageFile } from "./attachments.ts";

export type Urgency = "now" | "next" | "idle";

export type ComposerAction =
  | { type: "send"; text: string; urgency: Urgency }
  | { type: "command"; name: string; arg: string }
  | { type: "quit" }
  | { type: "interrupt" }
  | { type: "editor" }
  | { type: "chord" }
  | { type: "changed" }
  | { type: "ignored" };

export interface CommandSpec {
  name: string;
  args: string;
  summary: string;
}

export const COMMANDS: readonly CommandSpec[] = [
  { name: "answer", args: "#<n> | <words>", summary: "answer the open question" },
  { name: "question", args: "", summary: "show the open question; ↑/↓ and Enter pick" },
  { name: "now", args: "", summary: "next message interrupts the turn" },
  { name: "queue", args: "", summary: "next message waits until the session is idle" },
  { name: "next", args: "", summary: "next message arrives at the next safe point" },
  { name: "interrupt", args: "", summary: "interrupt the turn" },
  { name: "new", args: "[message]", summary: "start a new session like this one" },
  { name: "edit", args: "[text]", summary: "write the message in $EDITOR" },
  { name: "cancel", args: "<n>", summary: "cancel queued message n" },
  { name: "resend", args: "<n>", summary: "send n again when it was not confirmed" },
  { name: "take", args: "<n>", summary: "put unconfirmed send n back here" },
  { name: "copy", args: "", summary: "copy the last reply to the clipboard" },
  { name: "back", args: "", summary: "back to the session list (Esc, Ctrl-L)" },
  { name: "sessions", args: "", summary: "switch to another session (Ctrl-P)" },
  { name: "revive", args: "", summary: "start a stopped session again" },
  { name: "stop", args: "", summary: "stop the session (type it twice)" },
  { name: "archive", args: "", summary: "archive the session (type it twice)" },
  { name: "mouse", args: "", summary: "wheel off, so a plain drag selects text" },
  { name: "help", args: "", summary: "keys and commands" },
];

export type Chip = { kind: "image"; path: string } | { kind: "paste"; text: string; lines: number };

export interface CompletionItem {
  label: string;
  insert: string;
  detail: string;
  done: boolean;
}

export interface Completion {
  kind: "command" | "path";
  query: string;
  items: CompletionItem[];
  selected: number;
}

export interface Draft {
  text: string;
  cursor: number;
  chips: Map<string, Chip>;
  command: boolean;
}

export interface LayoutRow {
  start: number;
  end: number;
  text: string;
  hard: boolean;
}

export interface Layout {
  rows: LayoutRow[];
  caret: { row: number; col: number };
}

export type PathLister = (partial: string) => { name: string; dir: boolean }[];

export const CHORD_MS = 1500;
export const UNDO_LIMIT = 200;
export const HISTORY_LIMIT = 100;
export const PASTE_COLLAPSE_LINES = 6;
export const PASTE_COLLAPSE_CHARS = 800;
export const COMPLETION_SHOWN = 8;
export const URGENCY_COMMANDS: Readonly<Record<string, Urgency>> = { now: "now", next: "next", queue: "idle", idle: "idle" };
const URGENCY_CYCLE: Readonly<Record<Urgency, Urgency>> = { next: "now", now: "idle", idle: "next" };
const WORD = /[\p{L}\p{N}_]/u;

export class Composer {
  text = "";
  cursor = 0;
  urgency: Urgency = "next";
  room = 80;
  paths: PathLister | null = null;
  private commandMode = false;
  private ctrlXAt = -Infinity;
  private chipMap = new Map<string, Chip>();
  private imageCount = 0;
  private undoStack: Draft[] = [];
  private lastEdit: "type" | "space" | "delete" | null = null;
  private killed = "";
  private goal: number | null = null;
  private history: Draft[] = [];
  private recall: { index: number; stash: Draft } | null = null;
  private pick = 0;
  private dismissed: string | null = null;

  get empty(): boolean {
    return this.text.length === 0;
  }

  get isCommand(): boolean {
    return this.commandMode;
  }

  get recalling(): { index: number; total: number } | null {
    return this.recall ? { index: this.history.length - this.recall.index, total: this.history.length } : null;
  }

  chordArmed(now: number): boolean {
    return now - this.ctrlXAt < CHORD_MS;
  }

  get command(): CommandSpec | null {
    if (!this.commandMode) return null;
    const match = /^\/(\S+)\s/.exec(this.text);
    return match ? COMMANDS.find((command) => command.name === match[1]!.toLowerCase()) ?? null : null;
  }

  get historySize(): number {
    return this.history.length;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  set(text: string, keepCommand = false): void {
    this.text = text;
    this.cursor = text.length;
    this.commandMode = keepCommand && text.startsWith("/");
    this.reset();
  }

  clear(): void {
    this.text = "";
    this.cursor = 0;
    this.commandMode = false;
    this.reset();
  }

  private reset(): void {
    this.lastEdit = null;
    this.goal = null;
    this.recall = null;
    this.dismissed = null;
    this.pick = 0;
  }

  snapshot(): Draft {
    return { text: this.text, cursor: this.cursor, chips: new Map(this.chipMap), command: this.commandMode };
  }

  restore(draft: Draft): void {
    this.text = draft.text;
    this.cursor = Math.min(draft.cursor, draft.text.length);
    this.chipMap = new Map(draft.chips);
    this.commandMode = draft.command;
    this.goal = null;
    this.pick = 0;
    this.dismissed = null;
  }

  private remember(kind: "type" | "space" | "delete" | null): void {
    const coalesce = kind !== null && kind === this.lastEdit && kind !== "space";
    if (!coalesce) {
      this.undoStack.push(this.snapshot());
      if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
    }
    this.lastEdit = kind;
    this.recall = null;
    this.goal = null;
    this.dismissed = null;
    this.pick = 0;
  }

  undo(): boolean {
    const previous = this.undoStack.pop();
    if (!previous) return false;
    this.restore(previous);
    this.lastEdit = null;
    return true;
  }

  attach(image: ImageFile): string {
    if (![...this.chipMap.entries()].some(([label, chip]) => chip.kind === "image" && this.text.includes(label))) this.imageCount = 0;
    this.imageCount += 1;
    const chip = `[image ${this.imageCount}: ${image.name.replace(/[\[\]\n]/g, "_")}]`;
    this.remember(null);
    this.chipMap.set(chip, { kind: "image", path: image.path });
    this.placeChip(chip);
    this.commandMode = false;
    return chip;
  }

  private placeChip(chip: string): void {
    const before = this.text.slice(0, this.cursor);
    const after = this.text.slice(this.cursor);
    this.insert(`${before.length > 0 && !/\s$/.test(before) ? " " : ""}${chip}${/^\s/.test(after) ? "" : " "}`);
  }

  pasteChip(text: string): string {
    const lines = text.split("\n").length;
    const base = lines > 1 ? `pasted ${lines} lines` : `pasted ${text.length.toLocaleString("en-US")} chars`;
    let label = `[${base}]`;
    for (let n = 2; this.chipMap.has(label) && this.text.includes(label); n += 1) label = `[${base} #${n}]`;
    this.remember(null);
    this.chipMap.set(label, { kind: "paste", text, lines });
    this.placeChip(label);
    return label;
  }

  chips(): string[] {
    return [...this.chipMap.keys()].filter((chip) => this.text.includes(chip));
  }

  chip(label: string): Chip | undefined {
    return this.text.includes(label) ? this.chipMap.get(label) : undefined;
  }

  get outgoing(): string {
    return this.expand(this.text, true);
  }

  get editable(): string {
    return this.expand(this.text, false);
  }

  private expand(source: string, images: boolean): string {
    let body = source;
    const chips = this.chips();
    if (images && chips.some((chip) => this.chipMap.get(chip)!.kind === "image" && body.trimEnd().endsWith(chip))) body = body.trimEnd();
    for (const label of chips) {
      const chip = this.chipMap.get(label)!;
      if (chip.kind === "paste") body = body.split(label).join(chip.text);
      else if (images) body = body.split(label).join(`${label.slice(0, label.indexOf(":"))}: ${chip.path}]`);
    }
    return body;
  }

  expandChip(): boolean {
    const label = this.chipNear(this.cursor) ?? this.chips().filter((chip) => this.chipMap.get(chip)!.kind === "paste").at(-1);
    const chip = label ? this.chipMap.get(label) : undefined;
    if (!label || chip?.kind !== "paste") return false;
    const at = this.text.indexOf(label);
    this.remember(null);
    this.text = this.text.slice(0, at) + chip.text + this.text.slice(at + label.length);
    this.cursor = at + chip.text.length;
    return true;
  }

  private chipNear(index: number): string | undefined {
    return this.chips().find((chip) => {
      let at = this.text.indexOf(chip);
      while (at !== -1) {
        if (index >= at && index <= at + chip.length) return true;
        at = this.text.indexOf(chip, at + 1);
      }
      return false;
    });
  }

  private chipEndingAt(index: number): string | undefined {
    return this.chips().find((chip) => this.text.slice(0, index).endsWith(chip));
  }

  private chipStartingAt(index: number): string | undefined {
    return this.chips().find((chip) => this.text.startsWith(chip, index));
  }

  private settle(): void {
    if (!this.text.startsWith("/")) this.commandMode = false;
  }

  completion(): Completion | null {
    const before = this.text.slice(0, this.cursor);
    if (this.commandMode && /^\/\S*$/.test(before) && !/^\/\//.test(before)) {
      const query = before.slice(1).toLowerCase();
      if (this.dismissed === before) return null;
      const items = COMMANDS.filter((command) => command.name.startsWith(query))
        .concat(COMMANDS.filter((command) => !command.name.startsWith(query) && query.length > 1 && command.name.includes(query)))
        .map((command) => ({ label: `/${command.name}`, insert: `/${command.name}${command.args ? " " : ""}`, detail: command.args ? `${command.args} · ${command.summary}` : command.summary, done: command.args === "" }));
      if (items.length === 0) return null;
      return { kind: "command", query, items, selected: Math.min(this.pick, items.length - 1) };
    }
    const token = /(?:^|\s)@([^\s@]*)$/.exec(before);
    if (token && this.paths && this.dismissed !== before) {
      const query = token[1]!;
      const items = this.paths(query).slice(0, 50).map((entry) => {
        const dir = query.includes("/") ? query.slice(0, query.lastIndexOf("/") + 1) : "";
        const path = `${dir}${entry.name}${entry.dir ? "/" : ""}`;
        return { label: `@${path}`, insert: `@${path}${entry.dir ? "" : " "}`, detail: entry.dir ? "folder" : "", done: !entry.dir };
      });
      if (items.length === 0) return null;
      return { kind: "path", query, items, selected: Math.min(this.pick, items.length - 1) };
    }
    return null;
  }

  private accept(completion: Completion): void {
    const item = completion.items[completion.selected]!;
    const before = this.text.slice(0, this.cursor);
    const start = completion.kind === "command" ? 0 : before.lastIndexOf("@");
    let after = this.text.slice(this.cursor);
    const tail = /^\S*/.exec(after)![0];
    after = after.slice(tail.length);
    if (item.insert.endsWith(" ") && after.startsWith(" ")) after = after.slice(1);
    this.remember(null);
    this.text = this.text.slice(0, start) + item.insert + after;
    this.cursor = start + item.insert.length;
    if (completion.kind === "command") this.commandMode = true;
  }

  key(event: KeyEvent, now: number): ComposerAction {
    const afterCtrlX = now - this.ctrlXAt < CHORD_MS;
    this.ctrlXAt = -Infinity;
    if (event.type === "paste") {
      const text = event.text;
      const lines = text.split("\n").length;
      if (lines > PASTE_COLLAPSE_LINES || text.length > PASTE_COLLAPSE_CHARS) this.pasteChip(text);
      else {
        this.remember(null);
        this.insert(text);
      }
      this.settle();
      return { type: "changed" };
    }
    if (event.type === "text") {
      const startsCommand = this.empty && event.text.startsWith("/");
      this.remember(/\s/.test(event.text) ? "space" : "type");
      if (startsCommand) this.commandMode = true;
      this.insert(event.text);
      this.settle();
      return { type: "changed" };
    }
    const completion = event.name === "up" || event.name === "down" || event.name === "tab" || event.name === "enter" || event.name === "escape" ? this.completion() : null;
    if (completion) {
      switch (event.name) {
        case "up":
        case "down": {
          const count = completion.items.length;
          this.pick = (completion.selected + (event.name === "up" ? count - 1 : 1)) % count;
          return { type: "changed" };
        }
        case "escape":
          this.dismissed = this.text.slice(0, this.cursor);
          return { type: "changed" };
        case "tab":
          this.accept(completion);
          return { type: "changed" };
        case "enter": {
          const item = completion.items[completion.selected]!;
          if (completion.kind === "command" && this.text.trim() === item.label) break;
          this.accept(completion);
          if (completion.kind === "command" && item.done) return this.submit();
          return { type: "changed" };
        }
      }
    }
    if (event.name !== "up" && event.name !== "down") this.goal = null;
    switch (event.name) {
      case "enter":
        return this.submit();
      case "newline":
        this.remember(null);
        this.insert("\n");
        return { type: "changed" };
      case "tab":
        this.urgency = URGENCY_CYCLE[this.urgency];
        return { type: "changed" };
      case "escape":
        return { type: "ignored" };
      case "ctrl-c":
        if (this.empty) return { type: "quit" };
        this.remember(null);
        this.text = "";
        this.cursor = 0;
        this.commandMode = false;
        return { type: "changed" };
      case "ctrl-x":
        if (afterCtrlX) return { type: "interrupt" };
        this.ctrlXAt = now;
        return { type: "chord" };
      case "ctrl-e":
        if (afterCtrlX) return { type: "editor" };
        this.cursor = this.lineEnd();
        return { type: "changed" };
      case "ctrl-o":
        if (afterCtrlX) return this.expandChip() ? { type: "changed" } : { type: "ignored" };
        return { type: "ignored" };
      case "ctrl-z":
        return this.undo() ? { type: "changed" } : { type: "ignored" };
      case "ctrl-a":
      case "home":
        this.cursor = this.lineStart();
        return { type: "changed" };
      case "end":
        if (this.empty) return { type: "ignored" };
        this.cursor = this.lineEnd();
        return { type: "changed" };
      case "backspace": {
        if (this.cursor === 0) return { type: "ignored" };
        const size = this.chipEndingAt(this.cursor)?.length ?? this.graphemeBefore();
        this.remember(size > 2 ? null : "delete");
        this.text = this.text.slice(0, this.cursor - size) + this.text.slice(this.cursor);
        this.cursor -= size;
        this.settle();
        return { type: "changed" };
      }
      case "delete":
      case "ctrl-d": {
        if (this.cursor >= this.text.length) return { type: "ignored" };
        const size = this.chipStartingAt(this.cursor)?.length ?? this.graphemeAfter();
        this.remember(size > 2 ? null : "delete");
        this.text = this.text.slice(0, this.cursor) + this.text.slice(this.cursor + size);
        this.settle();
        return { type: "changed" };
      }
      case "left":
        this.cursor = Math.max(0, this.cursor - (this.chipEndingAt(this.cursor)?.length ?? this.graphemeBefore()));
        return { type: "changed" };
      case "right":
        this.cursor = Math.min(this.text.length, this.cursor + (this.chipStartingAt(this.cursor)?.length ?? this.graphemeAfter()));
        return { type: "changed" };
      case "word-left":
        this.cursor = this.wordStart(this.cursor);
        return { type: "changed" };
      case "word-right":
        this.cursor = this.wordEnd(this.cursor);
        return { type: "changed" };
      case "word-backspace": {
        if (this.cursor === 0) return { type: "ignored" };
        return this.kill(this.wordStart(this.cursor), this.cursor);
      }
      case "word-delete": {
        if (this.cursor >= this.text.length) return { type: "ignored" };
        return this.kill(this.cursor, this.wordEnd(this.cursor));
      }
      case "up":
      case "down":
        return this.vertical(event.name === "up" ? -1 : 1);
      case "ctrl-u": {
        const start = this.lineStart();
        if (start === this.cursor) return start > 0 ? this.kill(start - 1, start) : { type: "ignored" };
        return this.kill(start, this.cursor);
      }
      case "ctrl-k": {
        const end = this.lineEnd();
        if (end === this.cursor) return end < this.text.length ? this.kill(end, end + 1) : { type: "ignored" };
        return this.kill(this.cursor, end);
      }
      case "ctrl-w": {
        const before = this.text.slice(0, this.cursor);
        const spaced = before.replace(/\s+$/, "");
        const chip = this.chipEndingAt(spaced.length);
        const start = chip ? spaced.length - chip.length : spaced.replace(/\S+$/, "").length;
        if (start === this.cursor) return { type: "ignored" };
        return this.kill(start, this.cursor);
      }
      case "ctrl-y": {
        if (!this.killed) return { type: "ignored" };
        this.remember(null);
        this.insert(this.killed);
        this.settle();
        return { type: "changed" };
      }
      default:
        return { type: "ignored" };
    }
  }

  private kill(from: number, to: number): ComposerAction {
    this.remember(null);
    this.killed = this.text.slice(from, to);
    this.text = this.text.slice(0, from) + this.text.slice(to);
    this.cursor = from;
    this.settle();
    return { type: "changed" };
  }

  private graphemeBefore(): number {
    const head = this.text.slice(Math.max(0, this.cursor - 16), this.cursor);
    return graphemeList(head).at(-1)?.length ?? 1;
  }

  private graphemeAfter(): number {
    return graphemeList(this.text.slice(this.cursor, this.cursor + 16))[0]?.length ?? 1;
  }

  private wordStart(index: number): number {
    let at = index;
    for (;;) {
      const chip = this.chipEndingAt(at);
      if (chip) return at - chip.length;
      if (at === 0 || WORD.test(this.text[at - 1]!)) break;
      at -= 1;
    }
    while (at > 0 && WORD.test(this.text[at - 1]!)) at -= 1;
    return at;
  }

  private wordEnd(index: number): number {
    let at = index;
    for (;;) {
      const chip = this.chipStartingAt(at);
      if (chip) return at + chip.length;
      if (at >= this.text.length || WORD.test(this.text[at]!)) break;
      at += 1;
    }
    while (at < this.text.length && WORD.test(this.text[at]!)) at += 1;
    return at;
  }

  private submit(): ComposerAction {
    const text = this.text;
    if (text.trim().length === 0) return { type: "ignored" };
    this.record();
    if (this.commandMode && !text.startsWith("//")) {
      const match = /^\/(\S*)\s*([\s\S]*)$/.exec(this.expand(text, true).trim())!;
      this.recall = null;
      return { type: "command", name: match[1]!.toLowerCase(), arg: match[2]!.trim() };
    }
    const outgoing = this.outgoing;
    const body = this.commandMode ? outgoing.slice(1) : outgoing;
    const urgency = this.urgency;
    this.clear();
    this.undoStack = [];
    this.urgency = "next";
    return { type: "send", text: body, urgency };
  }

  private record(): void {
    const draft = this.snapshot();
    draft.cursor = draft.text.length;
    const last = this.history.at(-1);
    if (last && last.text === draft.text) return;
    this.history.push(draft);
    if (this.history.length > HISTORY_LIMIT) this.history.shift();
  }

  private insert(value: string): void {
    this.text = this.text.slice(0, this.cursor) + value + this.text.slice(this.cursor);
    this.cursor += value.length;
  }

  private lineStart(): number {
    return this.text.lastIndexOf("\n", this.cursor - 1) + 1;
  }

  private lineEnd(): number {
    const end = this.text.indexOf("\n", this.cursor);
    return end === -1 ? this.text.length : end;
  }

  layout(room = this.room): Layout {
    return layoutText(this.text, this.cursor, Math.max(4, room), this.chips());
  }

  private vertical(direction: -1 | 1): ComposerAction {
    const { rows, caret } = this.layout();
    const target = caret.row + direction;
    if (target < 0 || target >= rows.length) {
      if (direction === -1 && (this.empty || this.recall)) return this.older();
      if (direction === 1 && this.recall) return this.newer();
      if (direction === -1 && this.cursor > 0) {
        this.cursor = 0;
        return { type: "changed" };
      }
      if (direction === 1 && this.cursor < this.text.length) {
        this.cursor = this.text.length;
        return { type: "changed" };
      }
      return { type: "ignored" };
    }
    this.goal ??= caret.col;
    const row = rows[target]!;
    let col = 0;
    let at = row.start;
    for (const part of graphemeList(row.text)) {
      const size = cellWidth(sanitizeText(part));
      if (col + size > this.goal) break;
      col += size;
      at += part.length;
    }
    if (!row.hard && at === row.end && target < rows.length - 1) at = Math.max(row.start, at - (graphemeList(row.text).at(-1)?.length ?? 0));
    const chip = this.chips().find((label) => {
      const from = this.text.lastIndexOf(label, at - 1);
      return from !== -1 && from < at && at < from + label.length;
    });
    if (chip) at = this.text.lastIndexOf(chip, at - 1) + chip.length;
    this.cursor = at;
    return { type: "changed" };
  }

  private older(): ComposerAction {
    const index = (this.recall?.index ?? this.history.length) - 1;
    if (index < 0) return { type: "ignored" };
    const stash = this.recall?.stash ?? this.snapshot();
    this.restore(this.history[index]!);
    this.recall = { index, stash };
    this.cursor = this.text.length;
    return { type: "changed" };
  }

  private newer(): ComposerAction {
    if (!this.recall) return { type: "ignored" };
    const index = this.recall.index + 1;
    const stash = this.recall.stash;
    if (index >= this.history.length) {
      this.restore(stash);
      this.recall = null;
      this.cursor = this.text.length;
      return { type: "changed" };
    }
    this.restore(this.history[index]!);
    this.recall = { index, stash };
    this.cursor = this.text.length;
    return { type: "changed" };
  }
}

export function layoutText(text: string, cursor: number, room: number, chips: readonly string[]): Layout {
  const rows: LayoutRow[] = [];
  let caret = { row: 0, col: 0 };
  let offset = 0;
  for (const raw of text.split("\n")) {
    const parts = graphemeList(raw);
    const locked = lockedParts(raw, parts, chips);
    const first = rows.length;
    let start = 0;
    let used = 0;
    let space = -1;
    const starts: number[] = [0];
    for (let at = 0; at < parts.length; at += 1) {
      const size = cellWidth(sanitizeText(parts[at]!));
      if (used + size > room && at > start) {
        const cut = space > start ? space : at;
        starts.push(cut);
        start = cut;
        used = 0;
        for (let back = start; back < at; back += 1) used += cellWidth(sanitizeText(parts[back]!));
        space = -1;
      }
      used += size;
      if (/\s/.test(parts[at]!) && !locked[at]) space = at + 1;
    }
    const offsets: number[] = [0];
    for (const part of parts) offsets.push(offsets.at(-1)! + part.length);
    starts.forEach((from, n) => {
      const to = n + 1 < starts.length ? starts[n + 1]! : parts.length;
      rows.push({ start: offset + offsets[from]!, end: offset + offsets[to]!, text: parts.slice(from, to).join(""), hard: n + 1 === starts.length });
    });
    const lineEnd = offset + raw.length;
    if (cursor >= offset && cursor <= lineEnd) {
      for (let row = first; row < rows.length; row += 1) {
        const value = rows[row]!;
        const last = row === rows.length - 1;
        if (cursor < value.end || (cursor === value.end && last)) {
          caret = { row, col: cellWidth(sanitizeText(text.slice(value.start, cursor))) };
          break;
        }
      }
    }
    offset = lineEnd + 1;
  }
  return { rows, caret };
}

function lockedParts(text: string, parts: readonly string[], chips: readonly string[]): boolean[] {
  const locked = new Array<boolean>(parts.length).fill(false);
  for (const chip of chips) {
    let at = text.indexOf(chip);
    while (at !== -1) {
      let offset = 0;
      parts.forEach((part, index) => {
        if (offset > at && offset < at + chip.length) locked[index] = true;
        offset += part.length;
      });
      at = text.indexOf(chip, at + chip.length);
    }
  }
  return locked;
}
