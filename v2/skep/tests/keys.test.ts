import assert from "node:assert/strict";
import { test } from "node:test";
import { KeyParser, isUnbracketedPaste } from "../src/keys.ts";

test("text, control keys and arrows parse in order", () => {
  const keys = new KeyParser();
  assert.deepEqual([...keys.push("hi"), ...keys.push("\x1b[A"), ...keys.push("\r"), ...keys.push("\x03")], [
    { type: "text", text: "hi" },
    { type: "key", name: "up" },
    { type: "key", name: "enter" },
    { type: "key", name: "ctrl-c" },
  ]);
});

test("Alt-Enter is a newline and a lone escape is escape", () => {
  const keys = new KeyParser();
  assert.deepEqual(keys.push("\x1b\r"), [{ type: "key", name: "newline" }]);
  assert.deepEqual(keys.push("\x1b"), [{ type: "key", name: "escape" }]);
  assert.deepEqual(keys.push("\x1b\x1b"), []);
});

test("a bracketed paste stays one event, even split across chunks, and is never parsed for keys", () => {
  const keys = new KeyParser();
  assert.deepEqual(keys.push("a\x1b[20"), [{ type: "text", text: "a" }]);
  assert.deepEqual(keys.push("0~/now line one\r\n\x03line"), []);
  assert.deepEqual(keys.push(" two\x1b[20"), []);
  assert.deepEqual(keys.push("1~b"), [{ type: "paste", text: "/now line one\n\x03line twob" }]);
});

test("unknown escape sequences are dropped, not typed", () => {
  const keys = new KeyParser();
  assert.deepEqual(keys.push("\x1b[1;7Qx"), [{ type: "text", text: "x" }]);
});

test("without bracketed paste only a read that is one Enter submits; anything longer with CR, LF or Tab is a paste", () => {
  const keys = new KeyParser();
  assert.deepEqual(keys.push("line one\r/stop\rline three"), [{ type: "paste", text: "line one\n/stop\nline three" }]);
  assert.deepEqual(keys.push("/interrupt\r"), [{ type: "paste", text: "/interrupt\n" }]);
  assert.deepEqual(keys.push("x\x1b\x1by\r/answer yes\r"), [{ type: "paste", text: "x\n/answer yes\n" }]);
  assert.deepEqual(keys.push("a\tb"), [{ type: "paste", text: "a\tb" }]);
  assert.deepEqual(keys.push("\r", Date.now() + 1000), [{ type: "key", name: "enter" }]);
  assert.deepEqual(keys.push("\t", Date.now() + 2000), [{ type: "key", name: "tab" }]);
  assert.deepEqual(keys.push("\x1b\r", Date.now() + 3000), [{ type: "key", name: "newline" }]);
  assert.equal(isUnbracketedPaste("\r"), false);
});

test("an Enter arriving just after a paste read belongs to the paste", () => {
  const keys = new KeyParser();
  assert.deepEqual(keys.push("one\rtwo", 1000), [{ type: "paste", text: "one\ntwo" }]);
  assert.deepEqual(keys.push("\r", 1010), [{ type: "paste", text: "\n" }]);
  assert.deepEqual(keys.push("\r", 1200), [{ type: "key", name: "enter" }]);
});

test("a half escape (Alt-[ or Alt-O) times out instead of blocking the paste rule", () => {
  const keys = new KeyParser();
  assert.deepEqual(keys.push("\x1b[", 1000), []);
  assert.deepEqual(keys.push("a\rb", 1200), [{ type: "paste", text: "a\nb" }]);
});

test("lines before a bracketed paste marker are a paste too, and Ctrl-C or a stall ends a paste", () => {
  const keys = new KeyParser();
  assert.deepEqual(keys.push("before\r/stop\r\x1b[200~inside", 1000), []);
  assert.deepEqual(keys.push("\x03", 1100), [{ type: "paste", text: "before\n/stop\ninside" }, { type: "key", name: "ctrl-c" }]);
  assert.deepEqual(keys.push("\x1b[200~stuck", 2000), []);
  assert.deepEqual(keys.push("x", 5000), [{ type: "paste", text: "stuck" }, { type: "text", text: "x" }]);
});

test("a one-line paste that arrives as text and then a lone Enter does not submit; a typed Enter later does", () => {
  const keys = new KeyParser();
  assert.deepEqual(keys.push("/stop the build", 1000), [{ type: "text", text: "/stop the build" }]);
  assert.deepEqual(keys.push("\r", 1020), [{ type: "paste", text: "\n" }]);
  assert.deepEqual(keys.push("x", 2000), [{ type: "text", text: "x" }]);
  assert.deepEqual(keys.push("\r", 2010), [{ type: "key", name: "enter" }]);
});

test("bytes after the end of a bracketed paste in the same read stay part of the paste", () => {
  const keys = new KeyParser();
  assert.deepEqual(keys.push("\x1b[200~one\x1b[201~\r/stop\r", 1000), [{ type: "paste", text: "one\n/stop\n" }]);
});

test("2: within one read that holds any paste marker nothing submits, even a crafted end-then-start", () => {
  const keys = new KeyParser();
  assert.deepEqual(keys.push("A\x1b[201~\r/interrupt\r\x1b[200~B\x1b[201~", 1000), [{ type: "paste", text: "A\n/interrupt\nB" }]);
  assert.deepEqual(keys.push("\x1b[200~x\x1b[201~\r/stop\r/stop\r", 5000), [{ type: "paste", text: "x\n/stop\n/stop\n" }]);
  assert.deepEqual(keys.push("\x1b[201~\r/stop\r", 9000), [{ type: "paste", text: "\n/stop\n" }]);
});

test("6: a paste split as text, Enter, Enter in three reads does not send", () => {
  const keys = new KeyParser();
  assert.deepEqual(keys.push("first line", 1000), [{ type: "text", text: "first line" }]);
  assert.deepEqual(keys.push("\r", 1010), [{ type: "paste", text: "\n" }]);
  assert.deepEqual(keys.push("\r", 1020), [{ type: "paste", text: "\n" }]);
  assert.deepEqual(keys.push("\r", 2000), [{ type: "key", name: "enter" }]);
});

test("SGR and X10 mouse reports give wheel keys only; clicks, releases and drags are dropped, never typed", () => {
  const keys = new KeyParser();
  assert.deepEqual(keys.push("\x1b[<64;10;5M\x1b[<65;10;5M"), [{ type: "key", name: "wheel-up" }, { type: "key", name: "wheel-down" }]);
  assert.deepEqual(keys.push("\x1b[<68;10;5M"), [{ type: "key", name: "wheel-up" }]);
  assert.deepEqual(keys.push("a\x1b[<0;10;5M\x1b[<0;10;5mb\x1b[<32;11;5M"), [{ type: "text", text: "a" }, { type: "text", text: "b" }]);
  assert.deepEqual(keys.push("\x1b[M`!!\x1b[Ma!!"), [{ type: "key", name: "wheel-up" }, { type: "key", name: "wheel-down" }]);
  assert.deepEqual(keys.push("\x1b[<6", 1000), []);
  assert.deepEqual(keys.push("4;1;1M", 1001), [{ type: "key", name: "wheel-up" }]);
});

test("Alt-↑/↓ in both encodings and the new control keys", () => {
  const keys = new KeyParser();
  assert.deepEqual(keys.push("\x1b[1;3A"), [{ type: "key", name: "alt-up" }]);
  assert.deepEqual(keys.push("\x1b[1;3B"), [{ type: "key", name: "alt-down" }]);
  assert.deepEqual(keys.push("\x1b\x1b[A"), [{ type: "key", name: "alt-up" }]);
  assert.deepEqual(keys.push("\x1b\x1b[B"), [{ type: "key", name: "alt-down" }]);
  assert.deepEqual(["\x02", "\x06", "\x0e", "\x10", "\x18"].flatMap((chunk) => keys.push(chunk)), ["ctrl-b", "ctrl-f", "ctrl-n", "ctrl-p", "ctrl-x"].map((name) => ({ type: "key", name })));
});
