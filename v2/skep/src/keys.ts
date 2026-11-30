export type KeyName =
  | "enter" | "newline" | "backspace" | "delete" | "tab" | "escape"
  | "up" | "down" | "left" | "right" | "home" | "end" | "pageup" | "pagedown"
  | "ctrl-a" | "ctrl-c" | "ctrl-d" | "ctrl-e" | "ctrl-k" | "ctrl-l" | "ctrl-o" | "ctrl-u" | "ctrl-w" | "ctrl-x";

export type KeyEvent =
  | { type: "key"; name: KeyName }
  | { type: "text"; text: string }
  | { type: "paste"; text: string };

const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";

const SEQUENCES: ReadonlyArray<[string, KeyName]> = [
  ["\x1b[A", "up"], ["\x1b[B", "down"], ["\x1b[C", "right"], ["\x1b[D", "left"],
  ["\x1bOA", "up"], ["\x1bOB", "down"], ["\x1bOC", "right"], ["\x1bOD", "left"],
  ["\x1b[H", "home"], ["\x1b[F", "end"], ["\x1bOH", "home"], ["\x1bOF", "end"],
  ["\x1b[1~", "home"], ["\x1b[4~", "end"], ["\x1b[3~", "delete"],
  ["\x1b[5~", "pageup"], ["\x1b[6~", "pagedown"],
  ["\x1b\r", "newline"], ["\x1b\n", "newline"],
];

const CONTROL: Readonly<Record<string, KeyName>> = {
  "\r": "enter", "\n": "newline", "\t": "tab", "\x7f": "backspace", "\x08": "backspace",
  "\x01": "ctrl-a", "\x03": "ctrl-c", "\x04": "ctrl-d", "\x05": "ctrl-e", "\x0b": "ctrl-k",
  "\x0c": "ctrl-l", "\x0f": "ctrl-o", "\x15": "ctrl-u", "\x17": "ctrl-w", "\x18": "ctrl-x",
};

export class KeyParser {
  private pending = "";
  private paste: string | null = null;

  push(chunk: string): KeyEvent[] {
    if (this.paste === null && this.pending === "" && isUnbracketedPaste(chunk)) return [{ type: "paste", text: pastedText(chunk) }];
    const alone = this.pending === "" && chunk === "\x1b";
    const events: KeyEvent[] = [];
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
        events.push({ type: "paste", text: (this.paste + input.slice(0, end)).replace(/\r\n?/g, "\n") });
        this.paste = null;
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
          if (PASTE_START.startsWith(input) || /^\x1b[[O][0-9;]*$/.test(input)) {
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
  return chunk.length > 1 && !SINGLE_KEYS.has(chunk) && !chunk.includes("\x1b[200~") && /[\r\n\t]/.test(chunk);
}

function pastedText(chunk: string): string {
  return chunk.replace(/\x1b(?:\[[0-?]*[ -\/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[ -\/]*[0-~])?/g, "").replace(/\r\n?/g, "\n");
}
