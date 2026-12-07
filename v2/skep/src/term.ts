import { isPretty } from "../../cli/src/style.ts";
import { cellWidth, clipCells, sanitizeText } from "./text.ts";

export type Style = "dim" | "bold" | "red" | "green" | "yellow" | "cyan" | "inverse" | "title" | "warn" | "you" | "chip" | "pick";

export interface Span {
  text: string;
  style?: Style;
  own?: true;
}

export const OWN_MARK = "┃";

const BAR_LOOKALIKES = /^(\s*)[\u2500-\u257f\u2580-\u259f\u2758-\u275a\u23b8\u23b9\u23d0\u2223\uff5c\u00a6\u01c0\u05c0\u2502\u2503]/u;

function shownText(part: Span, first = false): string {
  const text = sanitizeText(part.text);
  if (part.own) return text;
  const plain = text.replaceAll(OWN_MARK, "|");
  return first ? plain.replace(BAR_LOOKALIKES, "$1|") : plain;
}

export function ownSpan(text: string, style?: Style): Span {
  return style === undefined ? { text, own: true } : { text, style, own: true };
}

export type Line = Span[];

export interface Frame {
  lines: Line[];
  cursor?: { row: number; col: number } | null;
}

export interface Screen {
  readonly columns: number;
  readonly rows: number;
  enter(): void;
  leave(): void;
  draw(frame: Frame): void;
  onResize(fn: () => void): void;
  onInput(fn: (chunk: string) => void): void;
  suspend<T>(fn: () => T): T;
  mouse(on: boolean): void;
}

const CSI = "\x1b[";
export type Colour = boolean | "mono";

const SGR: Readonly<Record<Style, string>> = {
  dim: "2", bold: "1", red: "31", green: "32", yellow: "33", cyan: "36", inverse: "7", title: "1", warn: "1;33", you: "1;36", chip: "36", pick: "1;36",
};

const MONO: Readonly<Record<Style, string>> = {
  dim: "2", bold: "1", red: "1", green: "", yellow: "1", cyan: "", inverse: "7", title: "1", warn: "1", you: "1", chip: "1", pick: "1",
};

export function colourMode(env: NodeJS.ProcessEnv = process.env, tty = Boolean(process.stdout.isTTY)): Colour {
  if (isPretty()) return true;
  const off = (env.NO_COLOR ?? "") !== "" || (env.HIVE_NO_COLOR ?? "") !== "";
  return off && tty && env.TERM !== "dumb" ? "mono" : false;
}

export function span(text: string, style?: Style): Span {
  return style === undefined ? { text } : { text, style };
}

export function line(text: string, style?: Style): Line {
  return [span(text, style)];
}

export function lines(texts: readonly string[], style?: Style): Line[] {
  return texts.map((text) => line(text, style));
}

export function lineText(value: Line): string {
  return value.map((part, index) => shownText(part, index === 0)).join("");
}

export function lineWidth(value: Line): number {
  return cellWidth(lineText(value));
}

export function renderLine(value: Line, width: number, colour: Colour): string {
  return drawLine(value, width, colour).out;
}

function drawLine(value: Line, width: number, colour: Colour): { out: string; used: number } {
  let out = "";
  let used = 0;
  for (const [index, part] of value.entries()) {
    if (used >= width) break;
    let text = shownText(part, index === 0);
    const size = cellWidth(text);
    if (used + size > width) text = clipCells(text, width - used);
    used += cellWidth(text);
    const code = colour && part.style ? (colour === "mono" ? MONO : SGR)[part.style] : "";
    out += code ? `${CSI}${code}m${text}${CSI}0m` : text;
  }
  return { out, used };
}

export function composeFrame(frame: Frame, rows: number, columns: number, colour: Colour = colourMode()): string {
  let out = `${CSI}?25l${CSI}H`;
  for (let row = 0; row < rows; row += 1) {
    const drawn = drawLine(frame.lines[row] ?? [], columns, colour);
    out += `${drawn.out}${CSI}0m${drawn.used < columns ? `${CSI}K` : ""}`;
    if (row < rows - 1) out += "\r\n";
  }
  if (frame.cursor) out += `${CSI}${frame.cursor.row + 1};${Math.max(1, Math.min(columns, frame.cursor.col + 1))}H${CSI}?25h`;
  return out;
}

export const MOUSE_ON = `${CSI}?1000h${CSI}?1006h`;
export const MOUSE_OFF = `${CSI}?1006l${CSI}?1000l`;

export class TtyScreen implements Screen {
  private entered = false;
  private mouseOn = true;
  private readonly input = process.stdin;
  private readonly output = process.stdout;

  get columns(): number {
    return this.output.columns || 80;
  }

  get rows(): number {
    return this.output.rows || 24;
  }

  enter(): void {
    if (this.entered) return;
    this.entered = true;
    if (this.input.isTTY) this.input.setRawMode(true);
    this.input.setEncoding("utf8");
    this.input.resume();
    this.output.write(`${CSI}?1049h${CSI}?2004h${CSI}?7l${this.mouseOn ? MOUSE_ON : ""}${CSI}2J`);
  }

  leave(): void {
    if (!this.entered) return;
    this.entered = false;
    this.output.write(`${CSI}0m${MOUSE_OFF}${CSI}?7h${CSI}?2004l${CSI}?25h${CSI}?1049l`);
    if (this.input.isTTY) this.input.setRawMode(false);
    this.input.pause();
  }

  draw(frame: Frame): void {
    if (!this.entered) return;
    this.output.write(composeFrame(frame, this.rows, this.columns));
  }

  mouse(on: boolean): void {
    if (on === this.mouseOn) return;
    this.mouseOn = on;
    if (this.entered) this.output.write(on ? MOUSE_ON : MOUSE_OFF);
  }

  onResize(fn: () => void): void {
    this.output.on("resize", fn);
  }

  onInput(fn: (chunk: string) => void): void {
    this.input.on("data", (chunk: string | Buffer) => fn(typeof chunk === "string" ? chunk : chunk.toString("utf8")));
  }

  suspend<T>(fn: () => T): T {
    const was = this.entered;
    this.leave();
    try {
      return fn();
    } finally {
      if (was) this.enter();
    }
  }
}
