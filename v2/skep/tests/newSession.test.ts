import assert from "node:assert/strict";
import { test } from "node:test";
import { NewSessionForm, defaultName, offeredHarnesses, expandHome, formDefaults, formFrame, modelOf, type SessionSource } from "../src/newSession.ts";
import { lineText } from "../src/term.ts";

const always = (): boolean => true;
const source = (agent: string, cwd: string, args: string[] | null = null, substrate = "hsr"): SessionSource => ({ agent, cwd, substrate, args });

test("modelOf reads --model x, --model=x and -m x, and nothing else", () => {
  assert.equal(modelOf(["--model", "opus"]), "opus");
  assert.equal(modelOf(["--effort", "high", "--model=fable"]), "fable");
  assert.equal(modelOf(["-m", "gpt-5"]), "gpt-5");
  assert.equal(modelOf(["--model"]), "");
  assert.equal(modelOf(null), "");
});

test("defaults: the source session's harness, model and directory win over the last one started", () => {
  const d = formDefaults({ harnesses: ["claude", "codex"], source: source("codex", "/repo/a", ["--model", "gpt-5"]), last: source("claude", "/repo/b", ["--model", "opus"]), cwd: "/here" });
  assert.equal(d.agent, "codex");
  assert.equal(d.model, "gpt-5");
  assert.equal(d.cwd, "/repo/a");
  assert.deepEqual(d.models, { claude: "opus", codex: "gpt-5" });
});

test("defaults: with no source, the last one started; with neither, claude in skep's own directory", () => {
  const last = formDefaults({ harnesses: ["claude", "codex"], source: null, last: source("codex", "/repo/b"), cwd: "/here" });
  assert.deepEqual([last.agent, last.model, last.cwd], ["codex", "", "/repo/b"]);
  const none = formDefaults({ harnesses: ["codex", "claude"], source: null, last: null, cwd: "/here" });
  assert.deepEqual([none.agent, none.cwd], ["claude", "/here"]);
  const noClaude = formDefaults({ harnesses: ["codex", "grok"], source: null, last: null, cwd: "/here" });
  assert.equal(noClaude.agent, "codex");
  assert.deepEqual(formDefaults({ harnesses: [], source: null, last: null, cwd: "/h" }).harnesses, ["claude"]);
});

test("defaults: a source on a harness this computer cannot run lends no harness; a Cell lends no directory", () => {
  const d = formDefaults({ harnesses: ["claude"], source: source("muse", "/repo/a"), last: null, cwd: "/here" });
  assert.equal(d.agent, "claude");
  assert.equal(d.cwd, "/repo/a");
  const cell = formDefaults({ harnesses: ["claude"], source: source("claude", "/cells/x/space", ["--model", "opus"], "cell"), last: source("claude", "/repo/b"), cwd: "/here" });
  assert.deepEqual([cell.cwd, cell.model], ["/repo/b", "opus"]);
});

test("the fast path: Enter on a fresh form asks for the default harness and directory, no parent, a stable key", () => {
  const form = new NewSessionForm(formDefaults({ harnesses: ["claude"], source: source("claude", "/repo/a", ["--model", "opus"]), last: null, cwd: "/here" }));
  assert.deepEqual(form.press({ type: "key", name: "enter" }), { type: "submit" });
  const request = form.request("/", always);
  assert.ok(!("error" in request));
  assert.equal(request.agent, "claude");
  assert.equal(request.cwd, "/repo/a");
  assert.equal(request.name, "a");
  assert.equal(request.parentId, null);
  assert.equal(request.substrate, "hsr");
  assert.ok(request.args?.includes("opus"));
  assert.equal(request.prompt, undefined);
  const again = form.request("/", always);
  assert.ok(!("error" in again));
  assert.equal(again.idempotencyKey, request.idempotencyKey);
  assert.notEqual(new NewSessionForm(form.defaults).key, form.key);
});

test("typing goes to the first message; Alt-Enter is a new line; the name comes from the message", () => {
  const form = new NewSessionForm(formDefaults({ harnesses: ["claude"], source: null, last: null, cwd: "/here" }));
  form.press({ type: "text", text: "fix the flaky test" });
  form.press({ type: "key", name: "newline" });
  form.press({ type: "text", text: "in skep" });
  const request = form.request("/", always);
  assert.ok(!("error" in request));
  assert.equal(request.prompt, "fix the flaky test\nin skep");
  assert.equal(request.name, "fix the flaky test in skep");
});

test("Tab and arrows move between fields; ←/→ and a letter choose the harness; the model follows it until edited", () => {
  const form = new NewSessionForm(formDefaults({ harnesses: ["claude", "codex", "grok"], source: source("claude", "/r", ["--model", "opus"]), last: source("codex", "/r", ["--model", "gpt-5"]), cwd: "/here" }));
  assert.equal(form.focus, "prompt");
  form.press({ type: "key", name: "tab" });
  assert.equal(form.focus, "harness");
  form.press({ type: "key", name: "right" });
  assert.deepEqual([form.agent, form.text.model], ["codex", "gpt-5"]);
  form.press({ type: "text", text: "g" });
  assert.deepEqual([form.agent, form.text.model], ["grok", ""]);
  form.press({ type: "key", name: "left" });
  form.press({ type: "key", name: "left" });
  assert.deepEqual([form.agent, form.text.model], ["claude", "opus"]);
  form.press({ type: "key", name: "down" });
  assert.equal(form.focus, "model");
  form.press({ type: "key", name: "ctrl-u" });
  form.press({ type: "text", text: "fable" });
  form.press({ type: "key", name: "up" });
  form.press({ type: "key", name: "right" });
  assert.deepEqual([form.agent, form.text.model], ["codex", "fable"], "an edited model stays when the harness changes");
  form.press({ type: "key", name: "up" });
  form.press({ type: "key", name: "up" });
  assert.equal(form.focus, "name", "↑ from the first field wraps to the last");
});

test("text editing in a field: cursor moves, backspace, Ctrl-W, and pasted newlines flatten outside the message", () => {
  const form = new NewSessionForm(formDefaults({ harnesses: ["claude"], source: null, last: null, cwd: "/here" }));
  form.focus = "name";
  form.press({ type: "paste", text: "one\ntwo" });
  assert.equal(form.text.name, "one two");
  form.press({ type: "key", name: "left" });
  form.press({ type: "key", name: "left" });
  form.press({ type: "key", name: "left" });
  form.press({ type: "key", name: "backspace" });
  assert.equal(form.text.name, "onetwo");
  form.press({ type: "key", name: "end" });
  form.press({ type: "key", name: "ctrl-w" });
  assert.equal(form.text.name, "");
});

test("Ctrl-C clears a field with text, then closes; Esc closes; keys do nothing while the spawn is in flight", () => {
  const form = new NewSessionForm(formDefaults({ harnesses: ["claude"], source: null, last: null, cwd: "/here" }));
  form.press({ type: "text", text: "hello" });
  assert.deepEqual(form.press({ type: "key", name: "ctrl-c" }), { type: "changed" });
  assert.equal(form.text.prompt, "");
  assert.deepEqual(form.press({ type: "key", name: "ctrl-c" }), { type: "cancel" });
  assert.deepEqual(form.press({ type: "key", name: "escape" }), { type: "cancel" });
  form.busy = true;
  assert.deepEqual(form.press({ type: "key", name: "enter" }), { type: "ignored" });
  assert.deepEqual(form.press({ type: "text", text: "x" }), { type: "ignored" });
});

test("the directory: ~ expands, relative resolves, a missing one is refused before Honeybee is asked", () => {
  assert.equal(expandHome("~/src", "/home/me"), "/home/me/src");
  assert.equal(expandHome("~", "/home/me"), "/home/me");
  assert.equal(expandHome("/abs", "/home/me"), "/abs");
  const form = new NewSessionForm(formDefaults({ harnesses: ["claude"], source: null, last: null, cwd: "/here" }));
  form.focus = "cwd";
  form.press({ type: "key", name: "ctrl-u" });
  form.press({ type: "text", text: "sub" });
  const relative = form.request("/base", always);
  assert.ok(!("error" in relative));
  assert.equal(relative.cwd, "/base/sub");
  const missing = form.request("/base", () => false);
  assert.ok("error" in missing && missing.field === "cwd");
  form.press({ type: "key", name: "ctrl-u" });
  const empty = form.request("/base", always);
  assert.ok("error" in empty && empty.field === "cwd");
});

test("defaultName trims long first messages at a word, and falls back to the directory", () => {
  assert.equal(defaultName("  short  ", "/r/x"), "short");
  assert.equal(defaultName("a".repeat(10) + " " + "b".repeat(20) + " " + "c".repeat(30), "/r/x"), `${"a".repeat(10)} ${"b".repeat(20)}…`);
  assert.equal(defaultName("", "/r/project"), "project");
});

test("the daemon's harness list replaces the guess, keeping the chosen harness when it can run", () => {
  const form = new NewSessionForm(formDefaults({ harnesses: ["codex"], source: source("codex", "/r"), last: null, cwd: "/here" }));
  form.offer(["claude", "codex"]);
  assert.deepEqual([form.harnesses, form.agent], [["claude", "codex"], "codex"]);
  form.offer(["claude", "grok"]);
  assert.equal(form.agent, "claude");
  form.offer([]);
  assert.deepEqual(form.harnesses, ["claude", "grok"]);
});

test("the form frame shows every field, the chosen harness and the keys, and puts the cursor in the focused field", () => {
  const form = new NewSessionForm(formDefaults({ harnesses: ["claude", "codex"], source: source("codex", "/repo/a", ["--model", "gpt-5"]), last: null, cwd: "/here" }));
  form.press({ type: "text", text: "hi" });
  const frame = formFrame(form, [], 20, 100);
  const text = frame.lines.map(lineText).join("\n");
  for (const want of ["New session", "First message", "Agent", "claude · codex", "Model", "gpt-5", "Directory", "/repo/a", "Name", "Enter start", "Esc cancel"]) assert.ok(text.includes(want), want);
  assert.equal(frame.lines.length, 20);
  assert.deepEqual(frame.cursor, { row: 2, col: 19 });
  assert.ok(frame.lines.some((value) => value.some((part) => part.text === "codex" && part.style === "bold")), "the chosen agent is bold");
});

test("offered harnesses: present and runnable ones, never the daemon's runtime-probe stub", () => {
  assert.deepEqual(offeredHarnesses([
    { harness: "claude", present: true, unavailable: null },
    { harness: "kimi", present: false, unavailable: null },
    { harness: "muse", present: true, unavailable: "keychain" },
    { harness: "runtime-probe", present: true, unavailable: null },
    { harness: "codex", present: true, unavailable: null },
  ]), ["claude", "codex"]);
});
