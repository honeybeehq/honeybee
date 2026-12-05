export type KeyName =
  | "enter" | "newline" | "backspace" | "delete" | "tab" | "escape"
  | "up" | "down" | "left" | "right" | "home" | "end" | "pageup" | "pagedown"
  | "alt-up" | "alt-down" | "wheel-up" | "wheel-down" | "shift-tab" | "f1"
  | "word-left" | "word-right" | "word-backspace" | "word-delete"
  | "ctrl-a" | "ctrl-b" | "ctrl-c" | "ctrl-d" | "ctrl-e" | "ctrl-f" | "ctrl-g" | "ctrl-k" | "ctrl-l" | "ctrl-n" | "ctrl-o" | "ctrl-p" | "ctrl-u" | "ctrl-v" | "ctrl-w" | "ctrl-x" | "ctrl-y" | "ctrl-z";

export type KeyEvent =
  | { type: "key"; name: KeyName }
  | { type: "text"; text: string }
  | { type: "paste"; text: string };

const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";

const SEQUENCES: ReadonlyArray<[string, KeyName]> = [
  ["\x1b[A", "up"], ["\x1b[B", "down"], ["\x1b[C", "right"], ["\x1b[D", "left"],
  ["\x1bOA", "up"], ["\x1bOB", "down"], ["\x1bOC", "right"], ["\x1bOD", "left"],
  ["\x1b[1;3A", "alt-up"], ["\x1b[1;3B", "alt-down"], ["\x1b\x1b[A", "alt-up"], ["\x1b\x1b[B", "alt-down"], ["\x1b\x1bOA", "alt-up"], ["\x1b\x1bOB", "alt-down"],
  ["\x1b[H", "home"], ["\x1b[F", "end"], ["\x1bOH", "home"], ["\x1bOF", "end"],
  ["\x1b[1~", "home"], ["\x1b[4~", "end"], ["\x1b[3~", "delete"],
  ["\x1b[5~", "pageup"], ["\x1b[6~", "pagedown"],
  ["\x1b[Z", "shift-tab"], ["\x1bOP", "f1"], ["\x1b[11~", "f1"],
  ["\x1b[7~", "home"], ["\x1b[8~", "end"], ["\x1b[1;5H", "home"], ["\x1b[1;5F", "end"],
  ["\x1b[1;3D", "word-left"], ["\x1b[1;3C", "word-right"], ["\x1b[1;5D", "word-left"], ["\x1b[1;5C", "word-right"],
  ["\x1b[1;9D", "word-left"], ["\x1b[1;9C", "word-right"], ["\x1b\x1b[D", "word-left"], ["\x1b\x1b[C", "word-right"],
  ["\x1bb", "word-left"], ["\x1bf", "word-right"], ["\x1b\x7f", "word-backspace"], ["\x1b\x08", "word-backspace"], ["\x1bd", "word-delete"],
  ["\x1b[3;3~", "word-delete"], ["\x1b[3;5~", "word-delete"],
  ["\x1b[13;2u", "newline"], ["\x1b[13;3u", "newline"], ["\x1b[27;2;13~", "newline"], ["\x1b[27;3;13~", "newline"],
  ["\x1b\r", "newline"], ["\x1b\n", "newline"],
];

const CONTROL: Readonly<Record<string, KeyName>> = {
  "\r": "enter", "\n": "newline", "\t": "tab", "\x7f": "backspace", "\x08": "backspace",
  "\x01": "ctrl-a", "\x02": "ctrl-b", "\x03": "ctrl-c", "\x04": "ctrl-d", "\x05": "ctrl-e", "\x06": "ctrl-f", "\x07": "ctrl-g", "\x0b": "ctrl-k",
  "\x0c": "ctrl-l", "\x0e": "ctrl-n", "\x0f": "ctrl-o", "\x10": "ctrl-p", "\x15": "ctrl-u", "\x16": "ctrl-v", "\x17": "ctrl-w", "\x18": "ctrl-x", "\x19": "ctrl-y", "\x1a": "ctrl-z", "\x1f": "ctrl-z",
};

const SGR_MOUSE = /^\x1b\[<(\d+);\d+;\d+[Mm]/;
const X10_MOUSE = /^\x1b\[M[\s\S]{3}/;

export function wheelOf(button: number): KeyName | null {
  const kind = button & 0b11000011;
  return kind === 64 ? "wheel-up" : kind === 65 ? "wheel-down" : null;
}

export const PASTE_QUIET_MS = 40;
export const PENDING_MS = 60;
export const PASTE_STALL_MS = 2000;

export class KeyParser {
  private pending = "";
  private paste: string | null = null;
  private lastAt = -Infinity;
  private lastPasteAt = -Infinity;
  private armed = false;

  push(chunk: string, now = Date.now()): KeyEvent[] {
    const wasArmed = this.armed;
    this.armed = false;
    const events: KeyEvent[] = [];
    if (this.paste !== null && (chunk === "\x03" || now - this.lastAt > PASTE_STALL_MS)) {
      events.push({ type: "paste", text: this.paste.replace(/\r\n?/g, "\n") });
      this.paste = null;
      this.pending = "";
      this.lastPasteAt = now;
      if (chunk === "\x03") {
        this.lastAt = now;
        events.push({ type: "key", name: "ctrl-c" });
        return events;
      }
    }
    if (this.pending !== "" && this.paste === null && now - this.lastAt > PENDING_MS) this.pending = "";
    this.lastAt = now;
    const combined = this.pending + chunk;
    if (this.paste !== null || combined.includes(PASTE_START) || combined.includes(PASTE_END)) {
      this.pending = "";
      for (const event of this.markedRead(combined, now)) events.push(event);
      return events;
    }
    if (this.paste === null && this.pending === "") {
      if ((chunk === "\r" || chunk === "\n") && wasArmed && now - this.lastPasteAt <= PASTE_QUIET_MS) {
        this.lastPasteAt = now;
        this.armed = true;
        events.push({ type: "paste", text: "\n" });
        return events;
      }
      const start = chunk.indexOf(PASTE_START);
      const head = start === -1 ? chunk : chunk.slice(0, start);
      if (isUnbracketedPaste(head)) {
        this.lastPasteAt = now;
        this.armed = true;
        events.push({ type: "paste", text: pastedText(head) });
        if (start === -1) return events;
        chunk = chunk.slice(start);
      } else if (start === -1 && isTextBurst(chunk)) {
        this.lastPasteAt = now;
        this.armed = true;
      }
    }
    const alone = this.pending === "" && chunk === "\x1b";
    let input = this.pending + chunk;
    this.pending = "";
    let text = "";
    const flushText = (): void => {
      if (text.length > 0) events.push({ type: "text", text });
      text = "";
    };
    while (input.length > 0) {
      if (this.paste !== null) {
        const end = input.indexOf(PASTE_END);
        if (end === -1) {
          const keep = partialSuffix(input, PASTE_END);
          this.paste += input.slice(0, input.length - keep);
          this.pending = input.slice(input.length - keep);
          return events;
        }
        const rest = input.slice(end + PASTE_END.length);
        events.push({ type: "paste", text: (this.paste + input.slice(0, end) + (rest.includes(PASTE_START) ? "" : pastedText(rest))).replace(/\r\n?/g, "\n") });
        this.paste = null;
        this.lastPasteAt = now;
        this.armed = true;
        if (!rest.includes(PASTE_START)) return events;
        input = input.slice(end + PASTE_END.length);
        continue;
      }
      if (input.startsWith(PASTE_START)) {
        flushText();
        this.paste = "";
        input = input.slice(PASTE_START.length);
        continue;
      }
      const head = input[0]!;
      if (head === "\x1b") {
        const sgr = SGR_MOUSE.exec(input);
        const x10 = sgr ? null : X10_MOUSE.exec(input);
        if (sgr || x10) {
          flushText();
          const wheel = sgr ? (sgr[0].endsWith("M") ? wheelOf(Number(sgr[1])) : null) : wheelOf(x10![0].charCodeAt(3) - 32);
          if (wheel) events.push({ type: "key", name: wheel });
          input = input.slice((sgr ?? x10)![0].length);
          continue;
        }
        const match = SEQUENCES.find(([sequence]) => input.startsWith(sequence));
        if (match) {
          flushText();
          events.push({ type: "key", name: match[1] });
          input = input.slice(match[0].length);
          continue;
        }
        if (input.length > 1 && (input[1] === "[" || input[1] === "O")) {
          const csi = /^\x1b[[O][0-9;]*[~A-Za-z]/.exec(input);
          if (csi) {
            flushText();
            input = input.slice(csi[0].length);
            continue;
          }
          if (PASTE_START.startsWith(input) || /^\x1b[[O][0-9;]*$/.test(input) || /^\x1b\[(?:<[0-9;]*|M[\s\S]{0,2})$/.test(input)) {
            flushText();
            this.pending = input;
            return events;
          }
        }
        flushText();
        if (alone) events.push({ type: "key", name: "escape" });
        input = input.slice(1);
        continue;
      }
      const control = CONTROL[head];
      if (control) {
        flushText();
        events.push({ type: "key", name: control });
        input = input.slice(1);
        continue;
      }
      if (head < " ") {
        input = input.slice(1);
        continue;
      }
      text += head;
      input = input.slice(1);
    }
    flushText();
    return events;
  }

  private markedRead(input: string, now: number): KeyEvent[] {
    let open = this.paste !== null;
    let buffer = this.paste ?? "";
    let at = 0;
    for (;;) {
      const start = input.indexOf(PASTE_START, at);
      const end = input.indexOf(PASTE_END, at);
      const next = [start, end].filter((index) => index !== -1).sort((a, b) => a - b)[0];
      if (next === undefined) {
        const rest = input.slice(at);
        const keep = Math.max(partialSuffix(rest, PASTE_START), partialSuffix(rest, PASTE_END));
        buffer += pastedText(rest.slice(0, rest.length - keep));
        this.pending = rest.slice(rest.length - keep);
        break;
      }
      buffer += pastedText(input.slice(at, next));
      open = next === start;
      at = next + (open ? PASTE_START.length : PASTE_END.length);
    }
    if (open || this.pending !== "") {
      this.paste = buffer;
      return [];
    }
    this.paste = null;
    this.lastPasteAt = now;
    this.armed = true;
    return buffer.length > 0 ? [{ type: "paste", text: buffer }] : [];
  }

  flushPending(): KeyEvent[] {
    if (this.pending === "\x1b") {
      this.pending = "";
      return [{ type: "key", name: "escape" }];
    }
    return [];
  }
}

function partialSuffix(input: string, marker: string): number {
  for (let size = Math.min(marker.length - 1, input.length); size > 0; size -= 1) {
    if (marker.startsWith(input.slice(input.length - size))) return size;
  }
  return 0;
}

const SINGLE_KEYS = new Set(["\x1b\r", "\x1b\n"]);

export function isUnbracketedPaste(chunk: string): boolean {
  return chunk.length > 1 && !SINGLE_KEYS.has(chunk) && /[\r\n\t]/.test(chunk);
}

function pastedText(chunk: string): string {
  return chunk.replace(/\x1b(?:\[[0-?]*[ -\/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[ -\/]*[0-~])?/g, "").replace(/\r\n?/g, "\n");
}

export function isTextBurst(chunk: string): boolean {
  return chunk.length > 1 && /^[^\x00-\x1f\x7f]+$/u.test(chunk);
}
