import assert from "node:assert/strict";
import { test } from "node:test";
import { Composer, CHORD_MS, composerLines } from "../src/composer.ts";
import type { KeyEvent, KeyName } from "../src/keys.ts";

const key = (name: KeyName): KeyEvent => ({ type: "key", name });
const text = (value: string): KeyEvent => ({ type: "text", text: value });

function typed(composer: Composer, ...events: KeyEvent[]): ReturnType<Composer["key"]>[] {
  return events.map((event) => composer.key(event, 1000));
}

test("Enter sends at next; Alt-Enter adds a line", () => {
  const composer = new Composer();
  const actions = typed(composer, text("one"), key("newline"), text("two"), key("enter"));
  assert.deepEqual(actions.at(-1), { type: "send", text: "one\ntwo", urgency: "next" });
  assert.equal(composer.empty, true);
});

test("Tab cycles the urgency of the next send, which then resets", () => {
  const composer = new Composer();
  typed(composer, key("tab"));
  assert.equal(composer.urgency, "now");
  assert.deepEqual(typed(composer, text("stop that"), key("enter")).at(-1), { type: "send", text: "stop that", urgency: "now" });
  assert.equal(composer.urgency, "next");
  typed(composer, key("tab"), key("tab"));
  assert.equal(composer.urgency, "idle");
});

test("a command is only what was typed at the start of an empty composer", () => {
  const composer = new Composer();
  composer.key({ type: "paste", text: "/Users/trmd/file.ts" }, 0);
  assert.deepEqual(composer.key(key("enter"), 0), { type: "send", text: "/Users/trmd/file.ts", urgency: "next" });
  assert.deepEqual(typed(composer, text("//compact"), key("enter")).at(-1), { type: "send", text: "/compact", urgency: "next" });
  assert.deepEqual(typed(composer, text("/answer #2"), key("enter")).at(-1), { type: "command", name: "answer", arg: "#2" });
  assert.equal(composer.text, "/answer #2");
  composer.clear();
  typed(composer, text("note: "), key("home"), key("ctrl-k"), text("/stop"));
  assert.equal(composer.isCommand, true);
  assert.equal(typed(composer, key("enter")).at(-1)?.type, "command");
  composer.clear();
  typed(composer, text("x /stop"));
  assert.deepEqual(typed(composer, key("enter")).at(-1), { type: "send", text: "x /stop", urgency: "next" });
  composer.set("/stop");
  assert.equal(typed(composer, key("enter")).at(-1)?.type, "send");
  composer.set("/stop", true);
  assert.equal(composer.isCommand, true);
  assert.equal(typed(composer, key("enter")).at(-1)?.type, "command");
});

test("a typed command keeps a paste as its argument", () => {
  const composer = new Composer();
  typed(composer, text("/now "));
  composer.key({ type: "paste", text: "pasted words" }, 0);
  assert.deepEqual(composer.key(key("enter"), 0), { type: "command", name: "now", arg: "pasted words" });
});

test("Ctrl-C clears a draft, then asks to quit", () => {
  const composer = new Composer();
  assert.deepEqual(typed(composer, text("draft"), key("ctrl-c")).at(-1), { type: "changed" });
  assert.equal(composer.empty, true);
  assert.deepEqual(composer.key(key("ctrl-c"), 0), { type: "quit" });
});

test("Ctrl-X Ctrl-X interrupts; Esc never does, and a Ctrl-X that waited too long starts over", () => {
  const composer = new Composer();
  assert.equal(composer.key(key("escape"), 0).type, "ignored");
  assert.equal(composer.key(key("escape"), 1).type, "ignored");
  assert.equal(composer.key(key("ctrl-x"), 10).type, "chord");
  assert.equal(composer.key(key("ctrl-x"), 20).type, "interrupt");
  assert.equal(composer.key(key("ctrl-x"), 30).type, "chord");
  assert.equal(composer.key(key("ctrl-x"), 30 + CHORD_MS).type, "chord");
  composer.key(text("x"), 40 + CHORD_MS);
  assert.equal(composer.key(key("ctrl-x"), 50 + CHORD_MS).type, "chord");
  assert.equal(composer.key(key("ctrl-e"), 60 + CHORD_MS).type, "editor");
});

test("Ctrl-X Ctrl-E opens the editor; Ctrl-E alone goes to the line end", () => {
  const composer = new Composer();
  typed(composer, text("abc"), key("home"));
  assert.equal(composer.key(key("ctrl-e"), 0).type, "changed");
  assert.equal(composer.cursor, 3);
  composer.key(key("ctrl-x"), 10);
  assert.equal(composer.key(key("ctrl-e"), 20).type, "editor");
});

test("cursor moves between lines and the view keeps the cursor line", () => {
  const composer = new Composer();
  typed(composer, text("abcdef"), key("newline"), text("xy"), key("up"));
  assert.equal(composer.cursor, 2);
  typed(composer, key("down"));
  assert.equal(composer.cursor, 9);
  const view = composerLines(composer, 40, "hint");
  assert.deepEqual(view.lines.map((value) => value.map((part) => part.text).join("")), ["› abcdef", "  xy"]);
  assert.deepEqual(view.cursor, { row: 1, col: 4 });
});

test("a long draft wraps at words, never splits a chip, and keeps the cursor where it is", () => {
  const composer = new Composer();
  typed(composer, text("the footer wraps at narrow widths "));
  composer.attach({ path: "/tmp/shot.png", name: "shot.png" });
  typed(composer, text("fix it"));
  const view = composerLines(composer, 24, "hint");
  const rows = view.lines.map((value) => value.map((part) => part.text).join(""));
  assert.deepEqual(rows, ["› the footer wraps at ", "  narrow widths ", "  [image 1: shot.png] ", "  fix it"]);
  assert.deepEqual(view.cursor, { row: 3, col: 8 });
  typed(composer, key("home"));
  assert.deepEqual(composerLines(composer, 24, "hint").cursor, { row: 0, col: 2 });
});

test("an attached image is one chip: Backspace and arrows treat it whole, send carries its path", () => {
  const composer = new Composer();
  typed(composer, text("see"));
  assert.equal(composer.attach({ path: "/tmp/a b.png", name: "a b.png" }), "[image 1: a b.png]");
  assert.equal(composer.text, "see [image 1: a b.png] ");
  typed(composer, text("and"));
  composer.attach({ path: "/tmp/c.png", name: "c].png" });
  assert.equal(composer.text, "see [image 1: a b.png] and [image 2: c_.png] ");
  typed(composer, key("backspace"), key("backspace"));
  assert.equal(composer.text, "see [image 1: a b.png] and ");
  assert.deepEqual(composer.chips(), ["[image 1: a b.png]"]);
  typed(composer, key("left"), key("left"), key("left"), key("left"), key("left"), key("left"));
  assert.equal(composer.cursor, 4);
  typed(composer, key("right"));
  assert.equal(composer.cursor, 22);
  typed(composer, key("left"), key("delete"));
  assert.equal(composer.text, "see  and ");
  assert.deepEqual(composer.chips(), []);
  composer.attach({ path: "/tmp/d.png", name: "d.png" });
  assert.deepEqual(typed(composer, key("enter")).at(-1), { type: "send", text: "see [image 1: /tmp/d.png] and ", urgency: "next" });
  composer.attach({ path: "/tmp/e.png", name: "e.png" });
  assert.deepEqual(typed(composer, key("enter")).at(-1), { type: "send", text: "[image 1: /tmp/e.png]", urgency: "next" });
});

test("a typed lookalike of a chip is plain text", () => {
  const composer = new Composer();
  typed(composer, text("[image 1: x.png]"), key("backspace"));
  assert.equal(composer.text, "[image 1: x.png");
});
