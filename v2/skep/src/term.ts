import { truncate, visibleLength } from "../../cli/src/style.ts";

export interface Frame {
  lines: string[];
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
}

const CSI = "\x1b[";

const SKEP_SGR = /^\x1b\[(?:0|1|2|3|4|7|3[1-6]|90|1;33)?m/;
const SEQUENCE = /^\x1b(?:\[[0-?]*[ -\/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[PX^_][^\x1b]*\x1b\\|[ -\/]*[0-~])/;
const UNSAFE = /[\x00-\x08\x0a-\x1a\x1c-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/;

export function sanitizeLine(line: string): string {
  let out = "";
  let at = 0;
  while (at < line.length) {
    const char = line[at]!;
    if (char === "\x1b") {
      const rest = line.slice(at);
      const own = SKEP_SGR.exec(rest);
      if (own) {
        out += own[0];
        at += own[0].length;
        continue;
      }
      const sequence = SEQUENCE.exec(rest);
      at += sequence ? sequence[0].length : 1;
      continue;
    }
    if (char === "\t") {
      out += "  ";
      at += 1;
      continue;
    }
    if (UNSAFE.test(char)) {
      at += 1;
      continue;
    }
    out += char;
    at += 1;
  }
  return out;
}

export function fitLine(line: string, width: number): string {
  if (width <= 0) return "";
  return visibleLength(line) > width ? truncate(line, width) : line;
}

export function composeFrame(frame: Frame, rows: number, columns: number): string {
  let out = `${CSI}?25l${CSI}H`;
  for (let row = 0; row < rows; row += 1) {
    const line = frame.lines[row] ?? "";
    out += `${fitLine(sanitizeLine(line), columns)}${CSI}0m${CSI}K`;
    if (row < rows - 1) out += "\r\n";
  }
  if (frame.cursor) out += `${CSI}${frame.cursor.row + 1};${Math.min(columns, frame.cursor.col + 1)}H${CSI}?25h`;
  return out;
}

export class TtyScreen implements Screen {
  private entered = false;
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
    this.output.write(`${CSI}?1049h${CSI}?2004h${CSI}2J`);
  }

  leave(): void {
    if (!this.entered) return;
    this.entered = false;
    this.output.write(`${CSI}?2004l${CSI}?25h${CSI}?1049l`);
    if (this.input.isTTY) this.input.setRawMode(false);
    this.input.pause();
  }

  draw(frame: Frame): void {
    if (!this.entered) return;
    this.output.write(composeFrame(frame, this.rows, this.columns));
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
