import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { ViewResult } from "../../daemon/src/protocol.ts";
import { App } from "../src/app.ts";
import type { HivedLink } from "../src/link.ts";
import { composeFrame, type Frame, type Screen } from "../src/term.ts";

const out = resolve(process.argv[2] ?? "captures");
const only = process.argv[3] ? new Set(process.argv[3].split(",")) : null;
const SIZES: Array<[number, number]> = [[140, 40], [100, 30], [80, 24]];
const THEMES = ["dark", "light", "nocolor"] as const;
type Theme = (typeof THEMES)[number];

class FakeScreen implements Screen {
  columns: number;
  rows: number;
  last: Frame = { lines: [] };
  private input: (chunk: string) => void = () => undefined;
  constructor(columns: number, rows: number) {
    this.columns = columns;
    this.rows = rows;
  }
  enter(): void {}
  leave(): void {}
  draw(frame: Frame): void { this.last = frame; }
  onResize(): void {}
  onInput(fn: (chunk: string) => void): void { this.input = fn; }
  suspend<T>(fn: () => T): T { return fn(); }
  mouse(): void {}
  type(...chunks: string[]): void {
    for (const chunk of chunks) {
      if (chunk.length > 1 && /^[^\x00-\x1f\x7f]+$/u.test(chunk)) for (const char of chunk) this.input(char);
      else this.input(chunk);
    }
  }
}

const tick = (ms = 30): Promise<void> => new Promise((done) => setTimeout(done, ms));

function view(working: boolean, waiting: boolean): ViewResult {
  return {
    view: { beeId: "b1", working, waitingForYou: waiting, blocked: false, reachable: true, flags: [], lastOutputAt: null, lifecycle: "active" },
    bee: { id: "b1", name: "parser-rewrite", handle: "parser", human_ref: null, agent: "claude", lifecycle: "active", sessionLogPath: null, cwd: resolve(import.meta.dirname, "..") },
  } as unknown as ViewResult;
}

function transcript(): Array<{ line: number; events: unknown[] }> {
  const rows: Array<{ line: number; events: unknown[] }> = [];
  let line = 1;
  const push = (event: Record<string, unknown>): void => {
    rows.push({ line: line++, events: [{ ts: "2026-12-05T12:00:00Z", ...event }] });
  };
  for (let turn = 0; turn < 12; turn += 1) {
    push({ kind: "message", role: "user", text: turn % 3 === 0 ? "Can you make the tokenizer stream instead of buffering the whole file? Keep the error positions exact." : "Looks good. Run the tests again and tell me what still fails." });
    push({ kind: "message", role: "assistant", text: "I'll read the tokenizer first, then change how it pulls input so positions stay exact while it streams." });
    push({ kind: "tool_call", callId: `c${turn}`, name: "Read", input: { file_path: "src/tokenizer.ts" } });
    push({ kind: "tool_result", callId: `c${turn}`, isError: false, output: "export class Tokenizer {\n  constructor(private readonly source: string) {}\n  next(): Token | null {\n    ..." });
    push({ kind: "tool_call", callId: `d${turn}`, name: "Bash", input: { command: "npm test -- tokenizer" } });
    push({ kind: "tool_result", callId: `d${turn}`, isError: false, output: "✓ 48 tests passed\n✗ 2 failed: positions after a CRLF\n" });
    push({ kind: "message", role: "assistant", text: "The tokenizer now streams in 64 KiB chunks. Two tests still fail: a CRLF that straddles a chunk boundary shifts the column by one. I'm fixing the carry next." });
  }
  return rows;
}

const PASTE = Array.from({ length: 142 }, (_, n) => `  at Parser.parseStatement (src/parser.ts:${200 + n}:${(n * 7) % 40})`).join("\n");
const SIX = ["Three things before you land this:", "", "1. keep the old buffer path behind a flag for a week", "2. the CRLF carry needs a test at exactly 65536 bytes", "3. update the changelog — streaming is user-visible", "Then ping me and I'll review."].join("\n");
const LONG = Array.from({ length: 22 }, (_, n) => `line ${n + 1}: ${["check the fixture", "the column math is off by one after a tab", "and 👍 emoji and 日本語 wide text must keep the caret right", "short"][n % 4]}`).join("\n");

interface State {
  name: string;
  working?: boolean;
  waiting?: boolean;
  queued?: number;
  steps: (screen: FakeScreen, app: App) => Promise<void> | void;
}

const STATES: State[] = [
  { name: "01-empty", waiting: true, steps: () => undefined },
  { name: "02-short", waiting: true, steps: (screen) => screen.type("Ship it, but keep the old path behind a flag") },
  { name: "03-six-lines", waiting: true, steps: (screen) => typeLines(screen, SIX) },
  { name: "04-overflow", waiting: true, steps: (screen) => typeLines(screen, LONG) },
  { name: "05-chips", waiting: true, steps: async (screen, app) => {
    screen.type("This stack trace is from the CI run ");
    screen.type(`\x1b[200~${PASTE}\x1b[201~`);
    await tick();
    const session = (app as unknown as { session: { composer: { attach(image: { path: string; name: string }): void } } }).session;
    session.composer.attach({ path: "/tmp/ci-failure.png", name: "ci-failure.png" });
    screen.type("— what broke?");
  } },
  { name: "06-slash", waiting: true, steps: (screen) => screen.type("/") },
  { name: "07-slash-args", waiting: true, steps: (screen) => screen.type("/an") },
  { name: "08-at-path", waiting: true, steps: (screen) => screen.type("look at @src/c") },
  { name: "09-history", waiting: true, steps: async (screen) => {
    screen.type("Run the CRLF test at exactly 65536 bytes", "\r");
    await tick();
    screen.type("Then update the changelog", "\r");
    await tick();
    screen.type("\x1b[A", "\x1b[A");
  } },
  { name: "10-working", working: true, queued: 2, steps: (screen) => screen.type("also check the Windows line endings") },
  { name: "11-waiting", waiting: true, steps: () => undefined },
  { name: "12-urgent", working: true, steps: (screen) => screen.type("\t", "stop — wrong branch") },
];

function typeLines(screen: FakeScreen, text: string): void {
  text.split("\n").forEach((part, index) => {
    if (index > 0) screen.type("\x1b\r");
    if (part) screen.type(part);
  });
}

async function capture(state: State, columns: number, rows: number): Promise<Frame> {
  const screen = new FakeScreen(columns, rows);
  const views = [view(state.working ?? false, state.waiting ?? false)];
  const pending = Array.from({ length: state.queued ?? 0 }, (_, n) => ({ id: 41 + n, body: n === 0 ? "and rerun the benchmark after" : "use the fixture from yesterday", urgency: "next", deliveryHold: null }));
  const link = {
    live: true,
    start() {},
    stop() {},
    async request(verb: string, params: Record<string, unknown> = {}) {
      if (verb === "list") return { views, matched: views.length };
      if (verb === "transcript.segments") return { beeId: params.beeId, segments: [], store: null, cursor: null, historyStartLine: null };
      if (verb === "mail.pending") return { messages: pending, hasMore: false };
      if (verb === "view") return views[0];
      if (verb === "send") return { messageId: 99, accepted: true };
      return {};
    },
  };
  const kernel = { answering: true, async execute() { return { ok: true as const, result: {} }; } };
  const app = new App({ screen, link: () => link as unknown as HivedLink, transcriptRoot: "/nonexistent", kernel });
  void app.run("b1");
  app.onState({ kind: "live" });
  app.onSnapshot(views, []);
  await tick(60);
  const internal = app as unknown as { session: { add(rows: unknown[], placement: string): void } | null; draw(): void };
  internal.session?.add(transcript(), "reset");
  internal.draw();
  await state.steps(screen, app);
  await tick(60);
  internal.draw();
  return screen.last;
}

const PALETTE: Record<Exclude<Theme, "nocolor">, Record<string, string>> = {
  dark: { bg: "#16181d", fg: "#d7dae0", "31": "#ef6b73", "32": "#8fc876", "33": "#e5c07b", "36": "#5fc4d6", dim: "0.55", caret: "#d7dae0" },
  light: { bg: "#fbfbfa", fg: "#2b2d33", "31": "#c4323f", "32": "#3d8a2f", "33": "#a2700b", "36": "#0b7a99", dim: "0.55", caret: "#2b2d33" },
};

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function html(frame: Frame, columns: number, rows: number, theme: Theme): string {
  const colour = theme === "nocolor" ? "mono" as const : true;
  const palette = PALETTE[theme === "light" ? "light" : "dark"];
  const ansi = composeFrame(frame, rows, columns, colour);
  const body = ansi.replace(/^\x1b\[\?25l\x1b\[H/, "").replace(/\x1b\[\d+;\d+H\x1b\[\?25h$/, "");
  const cursor = frame.cursor ? { row: frame.cursor.row, col: Math.max(0, Math.min(columns - 1, frame.cursor.col)) } : null;
  const lines = body.split("\r\n").map((raw, rowIndex) => {
    let state: string[] = [];
    let col = 0;
    let html = "";
    for (const part of raw.split(/(\x1b\[[0-9;]*[mK])/)) {
      if (part === "") continue;
      const sgr = /^\x1b\[([0-9;]*)m$/.exec(part);
      if (sgr) {
        state = sgr[1] === "0" || sgr[1] === "" ? [] : [...state, ...sgr[1]!.split(";")];
        continue;
      }
      if (/^\x1b\[K$/.test(part)) continue;
      for (const char of [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(part)].map((piece) => piece.segment)) {
        const css: string[] = [];
        let fg = palette.fg;
        let bg = "transparent";
        for (const code of state) {
          if (code === "1") css.push("font-weight:700");
          if (code === "2") css.push(`opacity:${palette.dim}`);
          if (["31", "32", "33", "36"].includes(code)) fg = palette[code]!;
          if (code === "7") [fg, bg] = [palette.bg, palette.fg];
        }
        const here = cursor && cursor.row === rowIndex && cursor.col === col;
        if (here) [fg, bg] = [palette.bg, palette.caret];
        const cells = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]|\p{Extended_Pictographic}/u.test(char) ? 2 : 1;
        html += `<span style="display:inline-block;width:${cells}ch;overflow:hidden;vertical-align:top;color:${fg};background:${bg};${css.join(";")}">${escapeHtml(char)}</span>`;
        col += cells;
      }
    }
    if (cursor && cursor.row === rowIndex && cursor.col >= col) html += `${" ".repeat(cursor.col - col)}<span style="display:inline-block;width:1ch;background:${palette.caret}"> </span>`;
    return html;
  });
  return `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:${palette.bg}}pre{margin:0;padding:14px 16px;font:14px/1.3 "DejaVu Sans Mono","Noto Sans Mono",monospace;color:${palette.fg};white-space:pre}</style><pre>${lines.join("\n")}</pre>`;
}

function chrome(): string {
  const root = join(homedir(), ".cache/ms-playwright");
  const dirs = readdirSync(root).filter((name) => name.startsWith("chromium_headless_shell-")).sort().reverse();
  for (const dir of dirs) {
    const path = join(root, dir, "chrome-headless-shell-linux64/chrome-headless-shell");
    if (existsSync(path)) return path;
  }
  throw new Error("no chromium");
}

async function main(): Promise<void> {
  mkdirSync(out, { recursive: true });
  const binary = chrome();
  for (const state of STATES) {
    if (only && !only.has(state.name)) continue;
    for (const [columns, rows] of SIZES) {
      const frame = await capture(state, columns, rows);
      for (const theme of THEMES) {
        const base = `${state.name}_${columns}x${rows}_${theme}`;
        const page = join(out, `${base}.html`);
        writeFileSync(page, html(frame, columns, rows, theme));
        writeFileSync(join(out, `${base}.txt`), composeFrame(frame, rows, columns, false).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").split("\r\n").map((text) => text.trimEnd()).join("\n"));
        const width = Math.ceil(columns * 8.43 + 32);
        const height = Math.ceil(rows * 18.2 + 28);
        execFileSync(binary, ["--no-sandbox", "--disable-gpu", "--hide-scrollbars", `--window-size=${width},${height}`, `--screenshot=${join(out, `${base}.png`)}`, `file://${page}`], { stdio: "ignore" });
      }
    }
  }
}

await main();
process.exit(0);
