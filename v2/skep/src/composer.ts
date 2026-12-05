import { span, type Line } from "./term.ts";
import { cellWidth, graphemeList, sanitizeText } from "./text.ts";
import type { KeyEvent } from "./keys.ts";
import type { ImageFile } from "./attachments.ts";

export type Urgency = "now" | "next" | "idle";

export type ComposerAction =
  | { type: "send"; text: string; urgency: Urgency }
  | { type: "command"; name: string; arg: string }
  | { type: "leave" }
  | { type: "interrupt" }
  | { type: "editor" }
  | { type: "chord" }
  | { type: "changed" }
  | { type: "ignored" };

export const CHORD_MS = 1500;
export const URGENCY_COMMANDS: Readonly<Record<string, Urgency>> = { now: "now", next: "next", queue: "idle", idle: "idle" };
const URGENCY_CYCLE: Readonly<Record<Urgency, Urgency>> = { next: "now", now: "idle", idle: "next" };

export class Composer {
  text = "";
  cursor = 0;
  urgency: Urgency = "next";
  private commandMode = false;
  private ctrlXAt = -Infinity;
  private readonly images = new Map<string, string>();
  private imageCount = 0;

  get empty(): boolean {
    return this.text.length === 0;
  }

  get isCommand(): boolean {
    return this.commandMode;
  }

  set(text: string, keepCommand = false): void {
    this.text = text;
    this.cursor = text.length;
    this.commandMode = keepCommand && text.startsWith("/");
  }

  clear(): void {
    this.text = "";
    this.cursor = 0;
    this.commandMode = false;
    this.images.clear();
    this.imageCount = 0;
  }

  attach(image: ImageFile): string {
    if (this.chips().length === 0) this.imageCount = 0;
    this.imageCount += 1;
    const chip = `[image ${this.imageCount}: ${image.name.replace(/[\[\]\n]/g, "_")}]`;
    this.images.set(chip, image.path);
    const before = this.text.slice(0, this.cursor);
    const after = this.text.slice(this.cursor);
    this.insert(`${before.length > 0 && !/\s$/.test(before) ? " " : ""}${chip}${/^\s/.test(after) ? "" : " "}`);
    this.commandMode = false;
    return chip;
  }

  chips(): string[] {
    return [...this.images.keys()].filter((chip) => this.text.includes(chip));
  }

  get outgoing(): string {
    let body = this.text;
    const chips = this.chips();
    if (chips.some((chip) => body.trimEnd().endsWith(chip))) body = body.trimEnd();
    for (const chip of chips) body = body.split(chip).join(`${chip.slice(0, chip.indexOf(":"))}: ${this.images.get(chip)!}]`);
    return body;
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

  key(event: KeyEvent, now: number): ComposerAction {
    const afterCtrlX = now - this.ctrlXAt < CHORD_MS;
    this.ctrlXAt = -Infinity;
    if (event.type === "paste") {
      this.insert(event.text);
      this.settle();
      return { type: "changed" };
    }
    if (event.type === "text") {
      if (this.empty && event.text.startsWith("/")) this.commandMode = true;
      this.insert(event.text);
      this.settle();
      return { type: "changed" };
    }
    switch (event.name) {
      case "enter":
        return this.submit();
      case "newline":
        this.insert("\n");
        return { type: "changed" };
      case "tab":
        this.urgency = URGENCY_CYCLE[this.urgency];
        return { type: "changed" };
      case "ctrl-c":
        if (this.empty) return { type: "leave" };
        this.clear();
        return { type: "changed" };
      case "ctrl-x":
        if (afterCtrlX) return { type: "interrupt" };
        this.ctrlXAt = now;
        return { type: "chord" };
      case "ctrl-e":
        if (afterCtrlX) return { type: "editor" };
        this.cursor = this.lineEnd();
        return { type: "changed" };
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
        const size = this.chipEndingAt(this.cursor)?.length ?? 1;
        this.text = this.text.slice(0, this.cursor - size) + this.text.slice(this.cursor);
        this.cursor -= size;
        this.settle();
        return { type: "changed" };
      }
      case "delete":
      case "ctrl-d": {
        if (this.cursor >= this.text.length) return { type: "ignored" };
        const size = this.chipStartingAt(this.cursor)?.length ?? 1;
        this.text = this.text.slice(0, this.cursor) + this.text.slice(this.cursor + size);
        this.settle();
        return { type: "changed" };
      }
      case "left":
        this.cursor = Math.max(0, this.cursor - (this.chipEndingAt(this.cursor)?.length ?? 1));
        return { type: "changed" };
      case "right":
        this.cursor = Math.min(this.text.length, this.cursor + (this.chipStartingAt(this.cursor)?.length ?? 1));
        return { type: "changed" };
      case "up":
      case "down":
        return this.moveLine(event.name === "up" ? -1 : 1);
      case "ctrl-u": {
        const start = this.lineStart();
        this.text = this.text.slice(0, start) + this.text.slice(this.cursor);
        this.cursor = start;
        this.settle();
        return { type: "changed" };
      }
      case "ctrl-k":
        this.text = this.text.slice(0, this.cursor) + this.text.slice(this.lineEnd());
        this.settle();
        return { type: "changed" };
      case "ctrl-w": {
        const before = this.text.slice(0, this.cursor);
        const cut = before.replace(/\S+\s*$/, "");
        this.text = cut + this.text.slice(this.cursor);
        this.cursor = cut.length;
        this.settle();
        return { type: "changed" };
      }
      default:
        return { type: "ignored" };
    }
  }

  private submit(): ComposerAction {
    const text = this.text;
    if (text.trim().length === 0) return { type: "ignored" };
    if (this.commandMode && !text.startsWith("//")) {
      const match = /^\/(\S*)\s*([\s\S]*)$/.exec(text.trim())!;
      return { type: "command", name: match[1]!.toLowerCase(), arg: match[2]!.trim() };
    }
    const outgoing = this.outgoing;
    const body = this.commandMode ? outgoing.slice(1) : outgoing;
    const urgency = this.urgency;
    this.clear();
    this.urgency = "next";
    return { type: "send", text: body, urgency };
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

  private moveLine(direction: -1 | 1): ComposerAction {
    const start = this.lineStart();
    const column = this.cursor - start;
    if (direction === -1) {
      if (start === 0) return { type: "ignored" };
      const previousStart = this.text.lastIndexOf("\n", start - 2) + 1;
      this.cursor = Math.min(previousStart + column, start - 1);
      return { type: "changed" };
    }
    const end = this.lineEnd();
    if (end >= this.text.length) return { type: "ignored" };
    const nextEnd = this.text.indexOf("\n", end + 1);
    this.cursor = Math.min(end + 1 + column, nextEnd === -1 ? this.text.length : nextEnd);
    return { type: "changed" };
  }
}

export const COMPOSER_MAX_ROWS = 6;

export function composerPrefix(composer: Composer): string {
  if (composer.isCommand) return "command › ";
  return composer.urgency === "next" ? "› " : composer.urgency === "now" ? "now › " : "queue › ";
}

export function composerLines(composer: Composer, width: number, placeholder: string): { lines: Line[]; cursor: { row: number; col: number } } {
  const prefix = composerPrefix(composer);
  const style = composer.isCommand ? "cyan" : composer.urgency === "next" ? undefined : "yellow";
  const chips = composer.chips();
  const room = Math.max(4, width - prefix.length - 1);
  const before = composer.text.slice(0, composer.cursor).split("\n");
  const cursorLine = before.length - 1;
  const cursorAt = graphemeList(sanitizeText(before[cursorLine] ?? "")).length;
  const rows: string[] = [];
  let cursor = { row: 0, col: 0 };
  composer.text.split("\n").forEach((raw, index) => {
    const text = sanitizeText(raw);
    const parts = softRows(text, room, chips);
    if (index === cursorLine) {
      let left = cursorAt;
      let row = 0;
      while (row < parts.length - 1 && left >= parts[row]!.length) left -= parts[row++]!.length;
      cursor = { row: rows.length + row, col: cellWidth(parts[row]!.slice(0, left).join("")) };
    }
    for (const part of parts) rows.push(part.join(""));
  });
  const first = Math.max(0, Math.min(cursor.row - COMPOSER_MAX_ROWS + 1, rows.length - COMPOSER_MAX_ROWS));
  const out: Line[] = rows.slice(first, first + COMPOSER_MAX_ROWS).map((text, index) => [span(index === 0 && first === 0 ? prefix : " ".repeat(prefix.length), style), ...chipSpans(text, chips)]);
  if (composer.empty) out[0] = [span(prefix, style), span(` ${placeholder}`, "dim")];
  return { lines: out, cursor: { row: cursor.row - first, col: prefix.length + cursor.col } };
}

function softRows(text: string, room: number, chips: readonly string[]): string[][] {
  const parts = graphemeList(text);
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
  const rows: string[][] = [];
  let start = 0;
  let used = 0;
  let space = -1;
  for (let index = 0; index < parts.length; index += 1) {
    const size = cellWidth(parts[index]!);
    if (used + size > room && index > start) {
      const cut = space > start ? space : index;
      rows.push(parts.slice(start, cut));
      start = cut;
      used = cellWidth(parts.slice(start, index).join(""));
      space = -1;
    }
    used += size;
    if (/\s/.test(parts[index]!) && !locked[index]) space = index + 1;
  }
  rows.push(parts.slice(start));
  return rows;
}

function chipSpans(text: string, chips: string[]): Line {
  if (chips.length === 0) return [span(text)];
  const pattern = new RegExp(chips.map((chip) => chip.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
  const out: Line = [];
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > at) out.push(span(text.slice(at, match.index)));
    out.push(span(match[0], "cyan"));
    at = match.index + match[0].length;
  }
  if (at < text.length || out.length === 0) out.push(span(text.slice(at)));
  return out;
}
