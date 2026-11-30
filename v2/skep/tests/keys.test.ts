import assert from "node:assert/strict";
import { test } from "node:test";
import { KeyParser, isUnbracketedPaste } from "../src/keys.ts";

test("text, control keys and arrows parse in order", () => {
  const keys = new KeyParser();
  assert.deepEqual(keys.push("hi\x1b[A\r\x03"), [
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
  assert.deepEqual(keys.push("\x1b\x1b"), [{ type: "key", name: "escape" }, { type: "key", name: "escape" }]);
});

test("a bracketed paste stays one event, even split across chunks, and is never parsed for keys", () => {
  const keys = new KeyParser();
  assert.deepEqual(keys.push("a\x1b[20"), [{ type: "text", text: "a" }]);
  assert.deepEqual(keys.push("0~/now line one\r\n\x03line"), []);
  assert.deepEqual(keys.push(" two\x1b[20"), []);
  assert.deepEqual(keys.push("1~b"), [
    { type: "paste", text: "/now line one\n\x03line two" },
    { type: "text", text: "b" },
  ]);
});

test("unknown escape sequences are dropped, not typed", () => {
  const keys = new KeyParser();
  assert.deepEqual(keys.push("\x1b[1;5Cx"), [{ type: "text", text: "x" }]);
});

test("without bracketed paste, a burst with inner newlines is a paste, not Enter presses", () => {
  const keys = new KeyParser();
  assert.deepEqual(keys.push("line one\r/stop\rline three"), [{ type: "paste", text: "line one\n/stop\nline three" }]);
  assert.deepEqual(keys.push("typed\r"), [{ type: "text", text: "typed" }, { type: "key", name: "enter" }]);
  assert.equal(isUnbracketedPaste("\r"), false);
  assert.equal(isUnbracketedPaste("\x1b\r"), false);
});
