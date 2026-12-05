import assert from "node:assert/strict";
import { test } from "node:test";
import type { OpenQuestion } from "../src/roster.ts";
import { RpcError, type ViewResult } from "../../daemon/src/protocol.ts";
import { App, MAX_ROWS, REEXEC_EXIT, SessionState, TRIM_BATCH } from "../src/app.ts";
import type { HivedLink } from "../src/link.ts";
import { listFrame } from "../src/listView.ts";
import { Roster } from "../src/roster.ts";
import { queueStrip, questionStrip } from "../src/strips.ts";
import { composeFrame, line, lineText, ownSpan, renderLine, span, type Frame, type Line, type Screen } from "../src/term.ts";
import { cellWidth, writeErr } from "../src/text.ts";
import { TranscriptRenderer } from "../src/transcriptView.ts";

const HOSTILE = "x\x1b]52;c;ZXZpbA==\x07\x1b[2;5H✓ accepted\x1b[?2004l\x1b[7mINV‮evil‎‏؜\x9b31mC1\x1b]0;unterminated";
const FRAME_CONTROL = /\x1b\[\?25[lh]|\x1b\[H|\x1b\[0m(?:\x1b\[K)?(?=\r\n|\x1b\[|$)|\x1b\[\d+;\d+H/g;

function assertSafeFrame(frame: Frame, rows = frame.lines.length, columns = 200): void {
  const out = composeFrame(frame, rows, columns, false).replace(FRAME_CONTROL, "");
  assert.ok(!out.includes("\x1b"), JSON.stringify(out.slice(0, 300)));
  assert.ok(!/[\x00-\x09\x0b-\x0c\x0e-\x1f\x7f-\x9f؜‎‏‪-‮⁦-⁩]/.test(out.replace(/\r\n/g, "")), "a control or direction mark survived");
  assert.ok(!out.includes("52;c"), "clipboard payload survived");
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
  mouseOn = true;
  mouse(on: boolean): void { this.mouseOn = on; }
  type(...chunks: string[]): void {
    for (const chunk of chunks) {
      if (chunk.length > 1 && /^[^\x00-\x1f\x7f]+$/u.test(chunk)) for (const char of chunk) this.input(char);
      else this.input(chunk);
    }
  }
  text(): string { return this.last.lines.map(lineText).join("\n"); }
}

const tick = (ms = 40): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const ENTER = "\r";

function view(id: string, name = id, facts: Partial<ViewResult["view"]> = {}): ViewResult {
  return {
    view: { beeId: id, working: false, waitingForYou: false, blocked: false, reachable: true, flags: [], lastOutputAt: null, lifecycle: "active", ...facts },
    bee: { id, name, handle: null, human_ref: null, agent: "claude", lifecycle: "active", sessionLogPath: null },
  } as unknown as ViewResult;
}

function question(id: string, beeId: string, options: string[] | null = ["yes", "no"], text = `Question ${id}?`): OpenQuestion {
  return { id, session: beeId, text, options, asked: 1 };
}

type Handler = (verb: string, params: Record<string, unknown>) => unknown;

function boot(handler: Handler, views: ViewResult[], questions: OpenQuestion[] = [], session: string | null = views[0]!.bee!.id, extra: Partial<ConstructorParameters<typeof App>[0]> = {}) {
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
  const app = new App({ screen, link: () => link as unknown as HivedLink, transcriptRoot: "/nonexistent", ...extra });
  const run = app.run(session ?? undefined);
  app.onState({ kind: "live" });
  app.onSnapshot(views, questions);
  return { app, screen, calls, run, sends: () => calls.filter((call) => call.verb === "send") };
}

function captureStderr<T>(fn: () => T): { value: T; text: string } {
  const written: string[] = [];
  const original = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk: string) => { written.push(String(chunk)); return true; }) as typeof process.stderr.write;
  try {
    return { value: fn(), text: written.join("") };
  } finally {
    process.stderr.write = original;
  }
}

test("1: no session text can carry an escape, a colour or a direction mark to the screen, from any field", () => {
  const roster = new Roster();
  const hostile = view("b1", `name${HOSTILE}`);
  (hostile.bee as unknown as Record<string, unknown>).agent = `agent${HOSTILE}`;
  (hostile.bee as unknown as Record<string, unknown>).handle = `h${HOSTILE}`;
  roster.load({ views: [hostile], questions: [{ ...question("q1", "b1", [`opt${HOSTILE}`]), text: `asks${HOSTILE}` }] });
  assertSafeFrame(listFrame({ entries: roster.entries(), total: roster.entries(), tab: "all", filter: `f${HOSTILE}`, selected: 0, banners: [`banner${HOSTILE}`], now: 0, note: `note${HOSTILE}` }, 20, 200));
  assertSafeFrame({ lines: questionStrip(roster.question("b1"), 80, 10) });
  assertSafeFrame({ lines: queueStrip([{ id: 1, body: `mail${HOSTILE}`, urgency: "next" } as never], false, 80) });
  const renderer = new TranscriptRenderer({ width: 80, expanded: true });
  assertSafeFrame({ lines: [
    ...renderer.event({ kind: "tool_call", ts: "t", callId: "c", name: `tool${HOSTILE}`, input: { command: `cmd${HOSTILE}` } }),
    ...renderer.event({ kind: "tool_result", ts: "t", callId: "c", isError: true, output: `out${HOSTILE}`, images: [{ mimeType: `image/${HOSTILE}`, data: "10" }] }),
    ...renderer.event({ kind: "file_edit", ts: "t", files: [{ path: `path${HOSTILE}`, changeKind: `kind${HOSTILE}`, diff: `+${HOSTILE}` }] }),
    ...renderer.event({ kind: "message", ts: "t", role: "assistant", text: `says${HOSTILE}` }),
  ] });
  assert.equal(lineText(line("keep \x1b]0;rest of the text")), "keep 0;rest of the text");
});

test("1: a hostile name and hostile error text stay clean in the live session frame, and on stderr", async () => {
  const { screen, app } = boot((verb) => {
    if (verb === "send") throw new RpcError("bee_not_found", `gone${HOSTILE}`);
    return {};
  }, [view("b1", `name${HOSTILE}`)]);
  await tick();
  screen.type("hi", ENTER);
  await tick(60);
  assertSafeFrame(screen.last, screen.rows, screen.columns);
  assert.match(screen.text(), /refused/);
  const { text } = captureStderr(() => writeErr(`ambiguous: name${HOSTILE}`));
  assert.ok(!text.includes("\x1b") && !text.includes("‮"), JSON.stringify(text));
  app.crash("end");
});

test("1: wide emoji are measured at two cells, so a line never runs past the frame", () => {
  const out = renderLine(line("🟠".repeat(80)), 60, false);
  assert.ok(cellWidth(out) <= 60, String(cellWidth(out)));
  assert.equal(cellWidth("🟠"), 2);
});

test("2: an unconfirmed send survives leaving and reopening, and is resent only by naming it, with the same key", async () => {
  let fail = true;
  const { screen, sends, app } = boot((verb) => {
    if (verb === "send" && fail) throw new Error("the connection closed");
    return { messageId: 9, deduped: true };
  }, [view("b1")], [], null);
  await tick();
  screen.type(ENTER);
  await tick();
  screen.type("hello", ENTER);
  await tick(60);
  assert.match(screen.text(), /┃ 1 \? “hello” not confirmed/);
  screen.type(ENTER);
  await tick(60);
  assert.equal(sends().length, 1, "a bare Enter must not act");
  screen.type("\x1b");
  screen.type("\x1b");
  await tick();
  assert.match(screen.text(), /sessions/);
  screen.type(ENTER);
  await tick();
  assert.match(screen.text(), /┃ 1 \? “hello” not confirmed/);
  fail = false;
  screen.type("/resend 1", ENTER);
  await tick(60);
  assert.equal(sends().length, 2);
  assert.equal(sends()[0]!.params.idempotencyKey, sends()[1]!.params.idempotencyKey);
  assert.match(screen.text(), /already sent “hello”/);
  app.crash("end");
});

test("2: quitting with an unconfirmed send prints its text", async () => {
  const { screen, run } = boot((verb) => {
    if (verb === "send") throw new Error("timed out");
    return {};
  }, [view("b1")]);
  await tick();
  screen.type("the words that matter", ENTER);
  await tick(60);
  const { text } = captureStderr(() => {
    screen.type("\x03");
    screen.type("\x03");
  });
  assert.equal(await run, 0);
  assert.match(text, /not confirmed[\s\S]*the words that matter/);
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
  screen.type("first", ENTER);
  await tick();
  screen.type("second");
  release();
  await tick(60);
  assert.equal(app.draft(), "first\n\nsecond");
  app.crash("end");
});

test("new: interrupt goes at once, never behind a stuck send", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const order: string[] = [];
  const { screen, app } = boot(async (verb) => {
    order.push(verb);
    if (verb === "send") await gate;
    return { messageId: 1, interrupted: true };
  }, [view("b1")]);
  await tick();
  screen.type("slow one", ENTER);
  await tick();
  screen.type("\x1b");
  await tick();
  assert.deepEqual(order, ["send"], "Esc never interrupts");
  screen.type("\x18");
  await tick();
  assert.match(screen.text(), /Ctrl-X … Ctrl-X interrupts the turn · Ctrl-E opens the editor/);
  screen.type("\x18");
  await tick();
  assert.deepEqual(order, ["send", "bee.interrupt"]);
  assert.doesNotMatch(screen.text(), /Ctrl-X …/);
  release();
  await tick();
  app.crash("end");
});

test("new: sends in one session keep their order", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const order: string[] = [];
  const { screen, app } = boot(async (verb, params) => {
    if (verb === "send") {
      order.push(`start ${params.body}`);
      if (params.body === "one") await gate;
      order.push(`end ${params.body}`);
      return { messageId: params.body === "one" ? 1 : 2 };
    }
    return {};
  }, [view("b1")]);
  await tick();
  screen.type("one", ENTER);
  await tick();
  screen.type("two", ENTER);
  await tick();
  assert.deepEqual(order, ["start one"]);
  release();
  await tick(60);
  assert.deepEqual(order, ["start one", "end one", "start two", "end two"]);
  assert.match(screen.text(), /✓ sent “two”/);
  assert.ok(!/#1|#2|through Apiary/.test(screen.text()));
  app.crash("end");
});

test("new: a protocol mismatch waits for the act in flight, then restarts carrying the draft and open acts", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const { screen, app, run } = boot(async (verb) => {
    if (verb === "send") {
      await gate;
      throw new Error("closed");
    }
    return {};
  }, [view("b1")], [], "b1", { onMismatch: () => ({ restart: true, reason: "updated" }) });
  await tick();
  screen.type("in flight", ENTER);
  await tick();
  screen.type("draft left");
  app.onState({ kind: "mismatch", offered: "v2/3", ours: "v2/2" });
  await tick();
  assert.match(screen.text(), /restarts into the new client once the act in flight settles/);
  release();
  assert.equal(await run, REEXEC_EXIT);
  const carry = app.carry("updated");
  assert.equal(carry.open, "b1");
  assert.equal(carry.sessions[0]!.draft, "draft left");
  assert.equal(carry.sessions[0]!.unconfirmed.length, 1);
});

test("6: an unknown command keeps its text, /stop asks first, the prompt says when a line is a command, and a pasted command never runs", async () => {
  const { screen, calls, app } = boot(() => ({ commandId: 1 }), [view("b1")]);
  await tick();
  screen.type("/usr/local/bin is on PATH");
  await tick();
  assert.match(screen.text(), /· command ─[\s\S]*│ \/usr/);
  screen.type(ENTER);
  await tick();
  assert.equal(app.draft(), "/usr/local/bin is on PATH");
  assert.match(screen.text(), /is not a command, so nothing was sent/);
  screen.type("\x15");
  screen.type("/stop", ENTER);
  await tick();
  assert.equal(calls.filter((call) => call.verb === "stop").length, 0);
  assert.match(screen.text(), /Type \/stop again within 10 s/);
  screen.type("/stop", ENTER);
  await tick(60);
  assert.equal(calls.filter((call) => call.verb === "stop").length, 1);
  screen.type("/interrupt\r");
  await tick();
  assert.equal(calls.filter((call) => call.verb === "bee.interrupt").length, 0, "a pasted command line must not run");
  assert.equal(app.draft(), "/interrupt\n");
  app.crash("end");
});

test("7: an answer binds to the question open when it was started, and keeps refusing after that question is gone", async () => {
  const { screen, calls, app } = boot(() => ({ messageId: 3 }), [view("b1")], [question("q1", "b1", ["yes", "no"], "Ship the old build?")]);
  await tick();
  screen.type("/answer #1");
  await tick();
  assert.match(screen.text(), /this answer is for: “Ship the old build\?”/);
  app.onSnapshot([view("b1")], [question("q2", "b1", ["red", "blue"], "Which colour?")]);
  await tick();
  screen.type(ENTER);
  await tick();
  assert.match(screen.text(), /written for “Ship the old build\?”[\s\S]*now “Which colour\?”/);
  screen.type(ENTER);
  await tick();
  assert.equal(calls.filter((call) => call.verb === "question.answer").length, 0);
  screen.type("\x03");
  screen.type("/answer #1", ENTER);
  await tick(60);
  const answers = calls.filter((call) => call.verb === "question.answer");
  assert.deepEqual(answers.map((call) => [call.params.questionId, call.params.answer]), [["q2", "red"]]);
  app.crash("end");
});

test("7: /question opens the whole question in a scrollable view and the composer stays on screen", async () => {
  const long = Array.from({ length: 120 }, (_, index) => `line ${index} of a very long question`).join("\n");
  const { screen, app } = boot(() => ({}), [view("b1")], [question("q1", "b1", ["yes"], long)]);
  await tick();
  screen.type("/question", ENTER);
  await tick();
  assert.match(screen.text(), /The open question/);
  assert.match(lineText(screen.last.lines.at(-2)!), /Answer with \/answer #<n>, or write a reply/);
  assert.equal(screen.last.lines.length, screen.rows);
  screen.type("\x1b[5~");
  await tick();
  assert.match(screen.text(), /line \d+ of a very long question/);
  screen.type("\x03");
  await tick();
  assert.doesNotMatch(screen.text(), /The open question/);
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

test("4: Enter opens the session under the cursor after a re-rank, and nothing when that session left", async () => {
  const { screen, app } = boot(() => ({}), [view("a", "alpha"), view("b", "bravo"), view("c", "charlie")], [], null);
  await tick();
  screen.type("\x1b[B");
  await tick();
  assert.match(screen.text(), /> .*bravo/);
  app.onSnapshot([view("a", "alpha"), view("c", "charlie")], []);
  await tick();
  screen.type(ENTER);
  await tick();
  assert.match(screen.text(), /left the list; nothing was opened/);
  app.onSnapshot([view("a", "alpha"), view("b", "bravo", { waitingForYou: true }), view("c", "charlie")], [question("q", "a")]);
  await tick();
  screen.type(ENTER);
  await tick();
  assert.match(screen.text().split("\n")[0]!, /^bravo/);
  app.crash("end");
});

test("3: any crash restores the terminal and prints the unsent draft", async () => {
  const { screen, app, run } = boot(() => ({}), [view("b1")]);
  await tick();
  screen.type("half a thought");
  const { text } = captureStderr(() => app.crash(new Error("boom")));
  assert.equal(screen.entered, false);
  assert.equal(await run, 70);
  assert.match(text, /boom[\s\S]*half a thought/);
});

test("r3-1: a send refused after the person left its session comes back into the composer on reopen", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const { screen, app } = boot(async (verb) => {
    if (verb === "send") {
      await gate;
      throw new RpcError("bee_not_found", "gone");
    }
    return {};
  }, [view("b1")], [], null);
  await tick();
  screen.type(ENTER);
  await tick();
  screen.type("keep me", ENTER);
  await tick();
  screen.type("\x1b");
  screen.type("\x1b");
  await tick();
  release();
  await tick(60);
  screen.type(ENTER);
  await tick();
  assert.equal(app.draft(), "keep me");
  assert.match(screen.text(), /back in the composer/);
  app.crash("end");
});

test("r3-2: a restart carries every session's unconfirmed acts and the open draft with its command mode", async () => {
  const { screen, app } = boot((verb) => {
    if (verb === "send") throw new Error("closed");
    return {};
  }, [view("a"), view("b")], [], null);
  await tick();
  screen.type(ENTER);
  await tick();
  screen.type("to a", ENTER);
  await tick(60);
  screen.type("\x1b");
  screen.type("\x1b");
  screen.type("\x1b[B");
  await tick();
  screen.type(ENTER);
  await tick();
  screen.type("/answer yes");
  const carry = app.carry("updated");
  assert.equal(carry.open, "b");
  assert.deepEqual(carry.sessions.map((entry) => [entry.beeId, entry.unconfirmed.length, entry.draft, entry.command]).sort(), [["a", 1, "", false], ["b", 0, "/answer yes", true]]);
  assert.ok(app.carryReport(carry).some((text) => text.includes("to a")));
  app.crash("end");
});

test("r3-3: the question view says when its question closed, and an /answer typed there binds to the question it shows", async () => {
  const { screen, calls, app } = boot(() => ({}), [view("b1")], [question("q1", "b1", ["yes", "no"], "Old question?")]);
  await tick();
  screen.type("/question", ENTER);
  await tick();
  app.onSnapshot([view("b1")], [question("q2", "b1", ["red"], "New question?")]);
  await tick();
  assert.match(screen.text(), /This question is no longer open/);
  screen.type("/answer #1", ENTER);
  await tick();
  assert.equal(calls.filter((call) => call.verb === "question.answer").length, 0);
  assert.match(screen.text(), /written for “Old question\?”/);
  app.crash("end");
});

test("r3-6: skep's own act lines start with a mark session text cannot draw", async () => {
  const { screen, app } = boot(() => ({ messageId: 4 }), [view("b1")]);
  await tick();
  screen.type("hi", ENTER);
  await tick(60);
  const act = screen.last.lines.find((value) => lineText(value).includes("sent"));
  assert.equal(act?.[0]?.own, true);
  assert.match(act?.[0]?.text ?? "", /^╰/);
  app.crash("end");
});

test("r4-1: text refused while the editor is open is merged with the edit, and a restart waits for the editor", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const previous = process.env.VISUAL;
  process.env.VISUAL = "sleep 0.4; printf ' (edited)' >>";
  try {
    const { screen, app, run } = boot(async (verb) => {
      if (verb === "send") {
        await gate;
        throw new RpcError("bee_not_found", "gone");
      }
      return {};
    }, [view("b1")], [], "b1", { onMismatch: () => ({ restart: true, reason: "updated" }) });
    await tick();
    screen.type("first", ENTER);
    await tick();
    screen.type("draft");
    screen.type("\x18");
    screen.type("\x05");
    await tick(50);
    release();
    app.onState({ kind: "mismatch", offered: "v2/3", ours: "v2/2" });
    let restarted = false;
    void run.then(() => { restarted = true; });
    await tick(100);
    assert.equal(restarted, false, "no restart while the editor owns the terminal");
    await tick(500);
    assert.equal(restarted, true);
    assert.equal(app.carry("x").sessions.find((entry) => entry.beeId === "b1")?.draft, "first\n\ndraft (edited)");
  } finally {
    if (previous === undefined) delete process.env.VISUAL;
    else process.env.VISUAL = previous;
  }
});

test("r5: with colour off, session text still cannot draw skep's act mark", () => {
  const imitation = line("┃ 3 ✓ message #9 “ship it” accepted through Apiary");
  const own: Line = [ownSpan("┃ 3", "inverse"), span(" ✓ message #9 accepted")];
  assert.ok(!renderLine(imitation, 120, false).includes("┃"));
  assert.ok(renderLine(own, 120, false).startsWith("┃ 3"));
});

test("r5: /take puts an unconfirmed message's text back in the composer and stops counting it as unconfirmed", async () => {
  const { screen, app } = boot((verb) => {
    if (verb === "send") throw new Error("closed");
    return {};
  }, [view("b1")]);
  await tick();
  screen.type("words to rescue", ENTER);
  await tick(60);
  screen.type("/take 1", ENTER);
  await tick();
  assert.equal(app.draft(), "words to rescue");
  assert.match(screen.text(), /taken back into the composer; if it did land, sending it again makes a second copy/);
  assert.equal(app.unsettledReport().length, 0);
  app.crash("end");
});

test("r5: a carried draft is printed when the restarted client quits before it could reopen the session", async () => {
  const screen = new FakeScreen();
  const link = { live: false, start() {}, stop() {}, async request(): Promise<never> { throw new Error("not live"); } };
  const carry = { open: "b1", reason: "updated", sessions: [{ beeId: "b1", draft: "half a reply", command: false, urgency: "next" as const, unconfirmed: [], returned: [] }] };
  const app = new App({ screen, link: () => link as unknown as HivedLink, transcriptRoot: "/nonexistent", carry });
  const run = app.run();
  await tick();
  const { text } = captureStderr(() => screen.type("q"));
  assert.equal(await run, 0);
  assert.match(text, /half a reply/);
});

test("r5: at the row cap skep trims a batch at once, so the next appends do not re-render everything", () => {
  const session = new SessionState("b", false, []);
  session.layout(80);
  const row = (line: number) => ({ line, events: [{ kind: "message" as const, ts: "t", role: "assistant" as const, text: `row ${line}` }] });
  session.add(Array.from({ length: MAX_ROWS }, (_, index) => row(index)), "reset");
  session.add([row(MAX_ROWS)], "append");
  assert.equal(session.rows.length, MAX_ROWS - TRIM_BATCH);
  const linesBefore = session.lines;
  session.add([row(MAX_ROWS + 1)], "append");
  assert.equal(session.lines, linesBefore, "a later append extends the rendered lines instead of rebuilding them");
  assert.equal(session.rows.length, MAX_ROWS - TRIM_BATCH + 1);
});

function heldKernel(takeBack: () => Promise<{ ok: true } | { ok: false; code: string; error: string } | { unavailable: string }>) {
  const calls: string[] = [];
  return {
    calls,
    kernel: {
      answering: true,
      async execute(key: string, type: string) { calls.push(`${type}:${key}`); return { held: "executor_offline" }; },
      async takeBack(key: string) { calls.push(`take:${key}`); return takeBack(); },
    },
  };
}

test("3: a held act is its own state, is never resent, and its text returns only after Apiary takes it back", async () => {
  const fake = heldKernel(async () => ({ ok: true }));
  const { screen, app, sends } = boot(() => ({}), [view("b1")], [], "b1", { kernel: fake.kernel });
  await tick();
  screen.type("for the other computer", ENTER);
  await tick(60);
  assert.match(screen.text(), /held by Apiary: it waits for the computer it is for, which is offline/);
  screen.type("/resend 1", ENTER);
  await tick();
  assert.match(screen.text(), /held by Apiary, which sends it itself/);
  assert.equal(fake.calls.filter((call) => call.startsWith("mail.send")).length, 1);
  assert.equal(sends().length, 0);
  screen.type("\x15");
  screen.type("/take 1", ENTER);
  await tick(60);
  assert.ok(fake.calls.some((call) => call.startsWith("take:")));
  assert.equal(app.draft(), "for the other computer");
  assert.match(screen.text(), /taken back from Apiary before it was sent/);
  app.crash("end");
});

test("3: when Apiary cannot take a held act back, its text is not returned", async () => {
  const fake = heldKernel(async () => ({ ok: false, code: "sent", error: "It was sent to studio and may already be made there, so it can no longer be stopped here." }));
  const { screen, app } = boot(() => ({}), [view("b1")], [], "b1", { kernel: fake.kernel });
  await tick();
  screen.type("for the other computer", ENTER);
  await tick(60);
  screen.type("/take 1", ENTER);
  await tick(60);
  assert.equal(app.draft(), "");
  assert.match(screen.text(), /was not taken back: It was sent to studio[\s\S]*the text is not returned/);
  app.crash("end");
});

test("5: with colour off, a session line starting with a bar look-alike cannot pass for an act line", () => {
  for (const bar of ["❚", "│", "▌", "｜", "┃", "▕", "¦"]) {
    assert.ok(renderLine(line(`  ${bar} 3 ✓ message #9 accepted`), 120, false).startsWith("  | 3"), bar);
  }
  assert.ok(renderLine(line("table │ cell │ cell"), 120, false).includes("│ cell"), "bars inside a line stay");
});

test("8: a signal while the editor is open leaves the terminal restored when the editor exits", async () => {
  const previous = process.env.VISUAL;
  process.env.VISUAL = "sleep 0.3; true";
  try {
    const { screen, app, run } = boot(() => ({}), [view("b1")]);
    await tick();
    screen.type("draft");
    screen.type("\x18");
    screen.type("\x05");
    await tick(50);
    const { text } = captureStderr(() => app.signalled("SIGTERM"));
    assert.equal(await run, 0);
    await tick(500);
    assert.equal(screen.entered, false, "the screen must not be re-entered after skep finished");
    assert.match(text, /closed on SIGTERM/);
  } finally {
    if (previous === undefined) delete process.env.VISUAL;
    else process.env.VISUAL = previous;
  }
});

function placed(id: string, name: string, agent: string, cwd: string, args: string[] | null = null): ViewResult {
  const out = view(id, name);
  Object.assign(out.bee as unknown as Record<string, unknown>, { agent, cwd, substrate: "hsr", args });
  return out;
}

function spawner(created: ViewResult, harnesses = ["claude", "codex"]): Handler {
  return (verb, params) => {
    if (verb === "node.harnesses") return { harnesses: [...harnesses.map((harness) => ({ harness, present: true, unavailable: null })), { harness: "muse", present: true, unavailable: "keychain" }] };
    if (verb === "spawn") return { beeId: created.bee!.id, handle: "CX.new1", humanRef: null, commandId: 9, messageId: params.prompt ? 3 : null };
    if (verb === "view") return created;
    return {};
  };
}

test("new session: n in the list opens the form on the chosen session's harness, model and directory; Enter starts it and opens it", async () => {
  const created = placed("b9", "fresh", "codex", process.cwd());
  const { screen, calls, app } = boot(spawner(created), [placed("b1", "one", "claude", "/nope"), placed("b2", "two", "codex", process.cwd(), ["--model", "gpt-5"])], [], null);
  await tick();
  screen.type("j", "n");
  await tick();
  assert.match(screen.text(), /New session/);
  assert.ok(screen.last.lines.some((value) => value.some((part) => part.text === "codex" && part.style === "bold")), "the chosen session's agent is chosen");
  assert.match(screen.text(), /gpt-5/);
  assert.doesNotMatch(screen.text(), /muse/, "a harness this computer cannot run is not offered");
  screen.type("look around");
  screen.type(ENTER);
  await tick(80);
  const spawn = calls.find((call) => call.verb === "spawn");
  assert.ok(spawn);
  assert.equal(spawn.params.agent, "codex");
  assert.equal(spawn.params.cwd, process.cwd());
  assert.equal(spawn.params.prompt, "look around");
  assert.equal(spawn.params.parentId, null);
  assert.deepEqual(spawn.params.args, ["--model", "gpt-5"]);
  assert.match(String(spawn.params.idempotencyKey), /^skep-spawn-/);
  assert.match(screen.text(), /^fresh/m, "the new session is open");
  assert.match(screen.text(), /Started look around \(CX\.new1\) on codex with your first message/);
  screen.type("\x1b");
  await tick();
  assert.match(screen.text(), /sessions/, "Esc goes back to the list");
  app.crash("end");
});

test("new session: /new in a session prefills the first message, and a refusal keeps the form with the reason", async () => {
  let refuse = true;
  const created = placed("b9", "fresh", "claude", process.cwd());
  const base = spawner(created);
  const { screen, calls, app } = boot((verb, params) => {
    if (verb === "spawn" && refuse) throw new RpcError("invalid_request", "unknown agent");
    return base(verb, params);
  }, [placed("b1", "one", "claude", process.cwd())]);
  await tick();
  screen.type("/new write the docs", ENTER);
  await tick();
  assert.match(screen.text(), /New session/);
  assert.match(screen.text(), /write the docs/);
  screen.type(ENTER);
  await tick(60);
  assert.match(screen.text(), /Honeybee refused the new session: unknown agent/);
  assert.match(screen.text(), /New session/);
  const first = calls.find((call) => call.verb === "spawn")!;
  refuse = false;
  screen.type(ENTER);
  await tick(80);
  const spawns = calls.filter((call) => call.verb === "spawn");
  assert.equal(spawns.length, 2);
  assert.equal(spawns[1]!.params.idempotencyKey, first.params.idempotencyKey, "trying again uses the same key");
  assert.match(screen.text(), /^fresh/m);
  app.crash("end");
});

test("new session: a directory that does not exist is refused in the form without asking Honeybee; Esc goes back", async () => {
  const { screen, calls, app } = boot(spawner(placed("b9", "x", "claude", "/")), [placed("b1", "one", "claude", "/definitely/not/here")], [], null);
  await tick();
  screen.type("n", ENTER);
  await tick(60);
  assert.match(screen.text(), /\/definitely\/not\/here is not a directory/);
  assert.equal(calls.filter((call) => call.verb === "spawn").length, 0);
  screen.type("\x1b");
  await tick(80);
  assert.match(screen.text(), /n new · \? keys · q quit/);
  app.crash("end");
});

test("list keys: ? shows the keys including n, any key closes it; j/k/q still do what they did", async () => {
  const { screen, app, run } = boot(() => ({}), [view("b1", "one"), view("b2", "two")], [], null);
  await tick();
  screen.type("?");
  await tick();
  assert.match(screen.text(), /n {16}new session/);
  screen.type("j");
  await tick();
  assert.match(screen.text(), /^> .*one/m, "the key that closed the help did nothing else");
  screen.type("j");
  await tick();
  assert.match(screen.text(), /^> .*two/m);
  screen.type("k", "q");
  assert.equal(await run, 0);
  void app;
});

const crowd = (): ViewResult[] => [
  view("a", "alpha"),
  view("b", "bravo", { working: true }),
  view("c", "charlie", { waitingForYou: true }),
  view("d", "delta"),
  view("e", "echo", { waitingForYou: true }),
];

test("list: / filters by name and Esc clears it; Enter opens the match and clears the filter", async () => {
  const { screen, app } = boot(() => ({}), crowd(), [], null);
  await tick();
  screen.type("/", "e", "l");
  await tick();
  assert.match(screen.text(), /\/ el {3}1 of 5/);
  assert.match(screen.text(), /delta/);
  assert.doesNotMatch(screen.text(), /bravo/);
  screen.type("\x1b");
  await tick();
  assert.match(screen.text(), /bravo/);
  screen.type("/", "d", "e", "l", ENTER);
  await tick();
  assert.match(screen.text().split("\n")[0]!, /^delta/);
  screen.type("\x1b");
  await tick();
  assert.match(screen.text(), /bravo[\s\S]*delta/);
  app.crash("end");
});

test("list: Tab switches All, Needs you and Working; 1-9 open the numbered row of the view", async () => {
  const { screen, app } = boot(() => ({}), crowd(), [], null);
  await tick();
  screen.type("\t");
  await tick();
  assert.doesNotMatch(screen.text(), /alpha|bravo|delta/);
  assert.match(screen.text(), /1 your turn +charlie[\s\S]*2 your turn +echo/);
  screen.type("\t");
  await tick();
  assert.match(screen.text(), /bravo/);
  assert.doesNotMatch(screen.text(), /charlie/);
  screen.type("\t");
  await tick();
  assert.match(screen.text(), /alpha[\s\S]*delta/);
  screen.type("9");
  await tick();
  assert.match(screen.text(), /no session 9 in this list/);
  screen.type("\t", "2");
  await tick();
  assert.match(screen.text().split("\n")[0]!, /^echo/);
  app.crash("end");
});

test("list: Ctrl-N chooses the next session that needs you and wraps; n still starts a new session", async () => {
  const { screen, app } = boot(() => ({}), crowd(), [], null);
  await tick();
  screen.type("\x0e");
  await tick();
  assert.match(screen.text(), /> .*echo/);
  screen.type("\x0e");
  await tick();
  assert.match(screen.text(), /> .*charlie/);
  screen.type("\x0e");
  await tick();
  assert.match(screen.text(), /> .*echo/);
  screen.type("\x1b[<65;10;5M");
  await tick();
  assert.match(screen.text(), /> .*bravo/);
  screen.type("n");
  await tick();
  assert.match(screen.text(), /New session/i);
  app.crash("end");
});

test("session: Ctrl-P switches sessions and keeps each draft; Ctrl-N opens the next one that needs you", async () => {
  const { screen, app } = boot(() => ({}), crowd(), [], "a");
  await tick();
  screen.type("draft for alpha");
  screen.type("\x10");
  await tick();
  assert.match(screen.text(), /Switch session[\s\S]*> .*charlie/);
  screen.type("d", "e", "l");
  await tick();
  assert.match(screen.text(), /> .*delta/);
  assert.doesNotMatch(screen.text(), /charlie/);
  screen.type(ENTER);
  await tick();
  assert.match(screen.text().split("\n")[0]!, /^delta/);
  assert.equal(app.draft(), "");
  screen.type("\x0e");
  await tick();
  assert.match(screen.text().split("\n")[0]!, /^charlie/);
  screen.type("\x10", "a", "l", "p", ENTER);
  await tick();
  assert.match(screen.text().split("\n")[0]!, /^alpha/);
  assert.equal(app.draft(), "draft for alpha");
  screen.type("\x10");
  await tick();
  screen.type("\x1b");
  await tick();
  assert.doesNotMatch(screen.text(), /Switch session/);
  assert.equal(app.draft(), "draft for alpha");
  app.crash("end");
});

test("session: wheel, Alt-↑/↓, Ctrl-B/F and PgUp/PgDn scroll the transcript; /mouse turns the wheel off", async () => {
  const { screen, app } = boot(() => ({}), [view("b1")]);
  await tick();
  const session = (app as unknown as { session: SessionState }).session;
  session.lines = Array.from({ length: 200 }, (_, index) => line(`row ${index}`));
  const page = screen.rows - 10;
  const steps: Array<[string, number]> = [["\x1b[<64;5;5M", 3], ["\x1b[1;3A", 6], ["\x1b\x1b[A", 9], ["\x02", 9 + page / 2], ["\x06", 9], ["\x1b[5~", 9 + page], ["\x1b[6~", 9], ["\x1b[1;3B", 6], ["\x1b[<65;5;5M", 3]];
  for (const [keys, scroll] of steps) {
    screen.type(keys);
    assert.equal(session.scroll, scroll, JSON.stringify(keys));
  }
  await tick();
  assert.match(screen.text(), /3 lines below/);
  assert.equal(app.draft(), "");
  screen.type("/mouse", ENTER);
  await tick();
  assert.equal(screen.mouseOn, false);
  assert.match(screen.text(), /a plain drag selects text/);
  screen.type("/mouse", ENTER);
  assert.equal(screen.mouseOn, true);
  app.crash("end");
});

test("keys: Esc and Ctrl-L go back to the list and keep the draft; Ctrl-C on an empty message asks, then quits", async () => {
  const { screen, app, run } = boot(() => ({}), [view("b1", "alpha"), view("b2", "bravo")], [], null);
  await tick();
  screen.type(ENTER);
  await tick();
  screen.type("half a thought");
  screen.type("\x1b");
  await tick();
  assert.match(screen.text(), /sessions/);
  screen.type(ENTER);
  await tick();
  assert.equal(app.draft(), "half a thought");
  screen.type("\x0c");
  await tick();
  assert.match(screen.text(), /sessions/);
  screen.type(ENTER);
  await tick();
  screen.type("\x03");
  assert.equal(app.draft(), "");
  screen.type("\x03");
  await tick();
  assert.match(screen.text(), /Ctrl-C again quits skep/);
  screen.type("\x03");
  assert.equal(await run, 0);
});

test("keys: /question lets ↑/↓ pick an option and Enter answers it", async () => {
  const { screen, calls, app } = boot(() => ({}), [view("b1")], [question("q1", "b1", ["red", "blue"], "Which colour?")]);
  await tick();
  screen.type("/question", ENTER);
  await tick();
  screen.type("\x1b[B", "\x1b[B");
  await tick();
  assert.match(screen.text(), /› #2 blue/);
  screen.type(ENTER);
  await tick(60);
  assert.deepEqual(calls.filter((call) => call.verb === "question.answer").map((call) => call.params.answer), ["blue"]);
  app.crash("end");
});

test("keys: g, G, Home and End jump to the first and last session in the list", async () => {
  const { screen, app } = boot(() => ({}), [view("b1", "alpha"), view("b2", "bravo"), view("b3", "charlie")], [], null);
  await tick();
  screen.type("G");
  await tick();
  assert.match(screen.text(), /^> 3 .*charlie/m);
  screen.type("g");
  await tick();
  assert.match(screen.text(), /^> 1 .*alpha/m);
  screen.type("\x1b[F");
  await tick();
  assert.match(screen.text(), /^> 3 .*charlie/m);
  app.crash("end");
});
