import assert from "node:assert/strict";
import { test } from "node:test";
import type { QuestionRow } from "../../core/src/types.ts";
import { RpcError, type ViewResult } from "../../daemon/src/protocol.ts";
import { App } from "../src/app.ts";
import type { HivedLink } from "../src/link.ts";
import { listFrame } from "../src/listView.ts";
import { Roster } from "../src/roster.ts";
import { queueStrip, questionStrip } from "../src/strips.ts";
import { composeFrame, sanitizeLine, type Frame, type Screen } from "../src/term.ts";
import { TranscriptRenderer } from "../src/transcriptView.ts";

const HOSTILE = "x\x1b]52;c;ZXZpbA==\x07\x1b[2;5H✓ message accepted\x1b[?2004l‮evil\x9b31m\x1b]0;unterminated";

function assertSafe(line: string): void {
  const safe = sanitizeLine(line);
  const withoutOwnColour = safe.replace(/\x1b\[(?:0|1|2|3|4|7|3[1-6]|90|1;33)?m/g, "");
  assert.ok(!/[\x00-\x1f\x7f-\x9f‪-‮⁦-⁩]/.test(withoutOwnColour), JSON.stringify(safe));
  assert.ok(!safe.includes("52;c"), "clipboard payload survived");
}

class FakeScreen implements Screen {
  columns = 100;
  rows = 40;
  entered = false;
  last: Frame = { lines: [] };
  private input: (chunk: string) => void = () => undefined;
  enter(): void { this.entered = true; }
  leave(): void { this.entered = false; }
  draw(frame: Frame): void { this.last = frame; }
  onResize(): void {}
  onInput(fn: (chunk: string) => void): void { this.input = fn; }
  suspend<T>(fn: () => T): T { return fn(); }
  type(chunk: string): void { this.input(chunk); }
  text(): string { return this.last.lines.map((line) => line.replace(/\x1b\[[0-9;]*m/g, "")).join("\n"); }
}

const tick = (ms = 40): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function view(id: string, name = id, facts: Partial<ViewResult["view"]> = {}): ViewResult {
  return {
    view: { beeId: id, working: false, waitingForYou: false, blocked: false, reachable: true, flags: [], lastOutputAt: null, lifecycle: "active", ...facts },
    bee: { id, name, handle: null, human_ref: null, agent: "claude", lifecycle: "active", sessionLogPath: null },
  } as unknown as ViewResult;
}

function question(id: string, beeId: string, options: string[] | null = ["yes", "no"]): QuestionRow {
  return { id, beeId, text: `Question ${id}?`, options, status: "open", askedAt: 1 } as unknown as QuestionRow;
}

type Handler = (verb: string, params: Record<string, unknown>) => unknown;

function boot(handler: Handler, views: ViewResult[], questions: QuestionRow[] = [], session: string | null = views[0]!.bee!.id) {
  const screen = new FakeScreen();
  const calls: Array<{ verb: string; params: Record<string, unknown> }> = [];
  const link = {
    live: true,
    start() {},
    stop() {},
    async request(verb: string, params: Record<string, unknown> = {}) {
      calls.push({ verb, params });
      if (verb === "list") return { views, matched: views.length };
      if (verb === "transcript.segments") return { beeId: params.beeId, segments: [], store: null, cursor: null, historyStartLine: null };
      if (verb === "mail.pending") return { messages: [], hasMore: false };
      return handler(verb, params);
    },
  };
  const app = new App({ screen, link: () => link as unknown as HivedLink, transcriptRoot: "/nonexistent" });
  const run = app.run(session ?? undefined);
  app.onState({ kind: "live" });
  app.onSnapshot(views, questions);
  return { app, screen, calls, run, sends: () => calls.filter((call) => call.verb === "send") };
}

test("1: every field that reaches the screen is sanitised at the frame boundary", () => {
  const roster = new Roster();
  const hostile = view("b1", `name${HOSTILE}`);
  (hostile.bee as unknown as Record<string, unknown>).agent = `agent${HOSTILE}`;
  roster.load({ views: [hostile], questions: [{ ...question("q1", "b1", [`opt${HOSTILE}`]), text: `asks${HOSTILE}` }] });
  for (const line of listFrame({ entries: roster.entries(), selected: 0, banners: [`banner${HOSTILE}`], now: 0, note: `note${HOSTILE}` }, 20, 200).lines) assertSafe(line);
  for (const line of questionStrip(roster.question("b1"), 80, 10)) assertSafe(line);
  for (const line of queueStrip([{ id: 1, body: `mail${HOSTILE}`, urgency: "next" } as never], false, 80)) assertSafe(line);
  const renderer = new TranscriptRenderer({ width: 80, expanded: false });
  for (const line of [
    ...renderer.event({ kind: "tool_call", ts: "t", callId: "c", name: `tool${HOSTILE}`, input: {} }),
    ...renderer.event({ kind: "tool_result", ts: "t", callId: "c", isError: false, output: "o", images: [{ mimeType: `image/${HOSTILE}`, data: "10" }] }),
    ...renderer.event({ kind: "file_edit", ts: "t", files: [{ path: `path${HOSTILE}`, changeKind: `kind${HOSTILE}` }] }),
  ]) assertSafe(line);
  const out = composeFrame({ lines: [`status${HOSTILE}`] }, 1, 200);
  assert.ok(!out.includes("52;c") && !out.includes("?2004l") && !out.includes("‮"));
  assert.equal(sanitizeLine("keep \x1b]0;rest of the text"), "keep 0;rest of the text");
});

test("1: a hostile session name and error text are clean in the live session frame", async () => {
  const { screen, app } = boot((verb) => {
    if (verb === "send") throw new RpcError("bee_not_found", `gone${HOSTILE}`);
    return {};
  }, [view("b1", `name${HOSTILE}`)]);
  await tick();
  screen.type("hi\r");
  await tick(60);
  for (const line of screen.last.lines) assertSafe(line);
  assert.match(screen.text(), /refused/);
  app.crash("end");
});

test("2: a send that was not confirmed is resent with the same key, never a new one", async () => {
  let first = true;
  const { screen, sends, app } = boot((verb) => {
    if (verb === "send" && first) {
      first = false;
      throw new Error("the connection closed");
    }
    return { messageId: 9, deduped: true };
  }, [view("b1")]);
  await tick();
  screen.type("hello\r");
  await tick(60);
  assert.match(screen.text(), /not confirmed/);
  assert.equal(app.draft(), "");
  screen.type("\r");
  await tick(60);
  assert.equal(sends().length, 2);
  assert.equal(sends()[0]!.params.idempotencyKey, sends()[1]!.params.idempotencyKey);
  assert.match(screen.text(), /already accepted/);
  app.crash("end");
});

test("2: a refused send puts its text back without dropping what was typed since", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const { screen, app } = boot(async (verb) => {
    if (verb === "send") {
      await gate;
      throw new RpcError("bee_not_found", "no such session");
    }
    return {};
  }, [view("b1")]);
  await tick();
  screen.type("first\r");
  await tick();
  screen.type("second");
  release();
  await tick(60);
  assert.equal(app.draft(), "first\n\nsecond");
  app.crash("end");
});

test("3: PgUp while history cannot load says so and keeps skep running", async () => {
  const screen = new FakeScreen();
  const link = {
    live: true, start() {}, stop() {},
    async request(verb: string, params: Record<string, unknown> = {}) {
      if (verb === "list") return { views: [view("b1")], matched: 1 };
      if (verb === "transcript.segments" && params.beforeOrdinal !== undefined) throw new Error("Honeybee is not answering");
      if (verb === "transcript.segments") return { beeId: "b1", segments: [{ ordinal: 3, firstLine: 40, projectedRef: "missing" }], store: { kind: "directory", root: "/nonexistent" }, cursor: null, historyStartLine: 1 };
      if (verb === "mail.pending") return { messages: [], hasMore: false };
      return {};
    },
  };
  const app = new App({ screen, link: () => link as unknown as HivedLink, transcriptRoot: "/nonexistent" });
  void app.run("b1");
  app.onState({ kind: "live" });
  app.onSnapshot([view("b1")], []);
  await tick();
  screen.type("\x1b[5~");
  await tick(60);
  assert.equal(screen.entered, true);
  assert.match(screen.text(), /Could not load earlier history/);
  app.crash("end");
});

test("4: Enter opens the session under the cursor even after the list re-ranks", async () => {
  const { screen, app } = boot(() => ({}), [view("a", "alpha"), view("b", "bravo")], [], null);
  await tick();
  screen.type("\x1b[B");
  await tick();
  assert.match(screen.text(), /> .*bravo/);
  app.onSnapshot([view("a", "alpha"), view("b", "bravo", { waitingForYou: true })], [question("q", "a")]);
  await tick();
  screen.type("\r");
  await tick();
  assert.match(screen.text().split("\n")[0]!, /^bravo/);
  app.crash("end");
});

test("5: acts in one session run in order, outcomes are listed, and quitting with one unsettled asks twice", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const order: string[] = [];
  const { screen, run, app } = boot(async (verb, params) => {
    if (verb === "send") {
      order.push(`start ${params.body}`);
      if (params.body === "one") await gate;
      order.push(`end ${params.body}`);
      return { messageId: params.body === "one" ? 1 : 2 };
    }
    return {};
  }, [view("b1")]);
  await tick();
  screen.type("one\r");
  await tick();
  screen.type("two\r");
  await tick();
  assert.deepEqual(order, ["start one"]);
  screen.type("\x03");
  await tick();
  assert.equal(screen.entered, true);
  assert.match(screen.text(), /not confirmed yet\. Ctrl-C again/);
  release();
  await tick(60);
  assert.deepEqual(order, ["start one", "end one", "start two", "end two"]);
  assert.match(screen.text(), /message #1 accepted[\s\S]*message #2 accepted/);
  screen.type("\x03");
  assert.equal(await run, 0);
  void app;
});

test("6: an unknown command keeps its text, and /stop asks before it acts", async () => {
  const { screen, calls, app } = boot(() => ({ commandId: 1 }), [view("b1")]);
  await tick();
  screen.type("/usr/local/bin is on PATH\r");
  await tick();
  assert.equal(app.draft(), "/usr/local/bin is on PATH");
  assert.match(screen.text(), /is not a command, so nothing was sent/);
  screen.type("\x15");
  screen.type("/stop\r");
  await tick();
  assert.equal(calls.filter((call) => call.verb === "stop").length, 0);
  assert.match(screen.text(), /Type \/stop again within 10 s/);
  screen.type("/stop\r");
  await tick(60);
  assert.equal(calls.filter((call) => call.verb === "stop").length, 1);
  app.crash("end");
});

test("7: an answer binds to the question on screen; a changed question is not answered", async () => {
  const { screen, calls, app } = boot(() => ({ messageId: 3 }), [view("b1")], [question("q1", "b1")]);
  await tick();
  screen.type("/answer #1");
  app.onSnapshot([view("b1")], [question("q2", "b1", ["red", "blue"])]);
  screen.type("\r");
  await tick();
  assert.equal(calls.filter((call) => call.verb === "question.answer").length, 0);
  assert.match(screen.text(), /The question changed/);
  screen.type("\r");
  await tick(60);
  const answers = calls.filter((call) => call.verb === "question.answer");
  assert.deepEqual(answers.map((call) => [call.params.questionId, call.params.answer]), [["q2", "red"]]);
  app.crash("end");
});

test("3: any crash restores the terminal and prints the unsent draft", async () => {
  const { screen, app, run } = boot(() => ({}), [view("b1")]);
  await tick();
  screen.type("half a thought");
  const written: string[] = [];
  const original = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk: string) => { written.push(String(chunk)); return true; }) as typeof process.stderr.write;
  try {
    app.crash(new Error("boom"));
  } finally {
    process.stderr.write = original;
  }
  assert.equal(screen.entered, false);
  assert.equal(await run, 70);
  assert.match(written.join(""), /boom[\s\S]*half a thought/);
});
