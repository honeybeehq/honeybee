import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { editInEditor } from "../src/editor.ts";

test("13: the editor runs without blocking skep, and its temp folder is removed", async () => {
  let ticks = 0;
  const timer = setInterval(() => { ticks += 1; }, 20);
  const screen = { left: 0, entered: 0, leave() { this.left += 1; }, enter() { this.entered += 1; } };
  const edited = await editInEditor("draft", screen, { ...process.env, VISUAL: "sleep 0.3; printf ' edited' >>" });
  clearInterval(timer);
  assert.equal(edited, "draft edited");
  assert.ok(ticks >= 5, `the event loop ran ${ticks} times while the editor was open`);
  assert.deepEqual([screen.left, screen.entered], [1, 1]);
  assert.equal(readdirSync(tmpdir()).filter((name) => name.startsWith("skep-edit-")).length, 0);
  assert.equal(await editInEditor("x", screen, { ...process.env, VISUAL: "false" }), null);
});
