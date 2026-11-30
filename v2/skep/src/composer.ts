import { span, type Line } from "./term.ts";
import { cellWidth, graphemeList, sanitizeText } from "./text.ts";
import type { KeyEvent } from "./keys.ts";

export type Urgency = "now" | "next" | "idle";

export type ComposerAction =
  | { type: "send"; text: string; urgency: Urgency }
  | { type: "command"; name: string; arg: string }
  | { type: "leave" }
  | { type: "interrupt" }
  | { type: "editor" }
  | { type: "changed" }
  | { type: "ignored" };

export const ESCAPE_PAIR_MS = 600;
export const URGENCY_COMMANDS: Readonly<Record<string, Urgency>> = { now: "now", next: "next", queue: "idle", idle: "idle" };
const URGENCY_CYCLE: Readonly<Record<Urgency, Urgency>> = { next: "now", now: "idle", idle: "next" };

export class Composer {
  text = "";
  cursor = 0;
  urgency: Urgency = "next";
  private commandMode = false;
  private lastEscapeAt = -Infinity;
  private ctrlXAt = -Infinity;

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
  }

  private settle(): void {
    if (!this.text.startsWith("/")) this.commandMode = false;
  }

  key(event: KeyEvent, now: number): ComposerAction {
    const afterCtrlX = now - this.ctrlXAt < 1500;
    this.ctrlXAt = -Infinity;
    if (event.type !== "key" || event.name !== "escape") this.lastEscapeAt = -Infinity;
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
      case "escape":
        if (now - this.lastEscapeAt <= ESCAPE_PAIR_MS) {
          this.lastEscapeAt = -Infinity;
          return { type: "interrupt" };
        }
        this.lastEscapeAt = now;
        return { type: "ignored" };
      case "ctrl-x":
        this.ctrlXAt = now;
        return { type: "ignored" };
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
      case "backspace":
        if (this.cursor === 0) return { type: "ignored" };
        this.text = this.text.slice(0, this.cursor - 1) + this.text.slice(this.cursor);
        this.cursor -= 1;
        this.settle();
        return { type: "changed" };
      case "delete":
      case "ctrl-d":
        if (this.cursor >= this.text.length) return { type: "ignored" };
        this.text = this.text.slice(0, this.cursor) + this.text.slice(this.cursor + 1);
        this.settle();
        return { type: "changed" };
      case "left":
        this.cursor = Math.max(0, this.cursor - 1);
        return { type: "changed" };
      case "right":
        this.cursor = Math.min(this.text.length, this.cursor + 1);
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
    const body = this.commandMode ? text.slice(1) : text;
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
  const room = Math.max(4, width - prefix.length - 1);
  const logical = composer.text.split("\n").map(sanitizeText);
  const before = composer.text.slice(0, composer.cursor).split("\n");
  const cursorLine = before.length - 1;
  const cursorCol = cellWidth(sanitizeText(before[before.length - 1] ?? ""));
  const first = Math.max(0, Math.min(cursorLine - COMPOSER_MAX_ROWS + 1, logical.length - COMPOSER_MAX_ROWS));
  const shown = logical.slice(first, first + COMPOSER_MAX_ROWS);
  const shift = Math.max(0, cursorCol - room + 1);
  const out: Line[] = shown.map((text, index) => {
    const lead = index === 0 && first === 0 ? prefix : " ".repeat(prefix.length);
    const body = first + index === cursorLine ? dropCells(text, shift) : text;
    return [span(lead, style), span(body)];
  });
  if (composer.empty) out[0] = [span(prefix, style), span(placeholder, "dim")];
  return { lines: out, cursor: { row: cursorLine - first, col: prefix.length + cursorCol - shift } };
}

function dropCells(text: string, cells: number): string {
  let dropped = 0;
  const parts = graphemeList(text);
  let index = 0;
  while (index < parts.length && dropped < cells) {
    dropped += cellWidth(parts[index]!);
    index += 1;
  }
  return parts.slice(index).join("");
}
