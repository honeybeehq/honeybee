import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { existsSync } from "node:fs";
import { CARRY_ENV, currentClient, putCarry, reexecDecision, takeCarry } from "../src/reexec.ts";

test("a mismatch restarts into the installed client, again on a later update, but never back where it came from", () => {
  assert.deepEqual(reexecDecision("/rt/b/dist/skep.js", "/rt/a/dist/skep.js", undefined), { action: "reexec", target: "/rt/b/dist/skep.js" });
  assert.deepEqual(reexecDecision("/rt/c/dist/skep.js", "/rt/b/dist/skep.js", "/rt/a/dist/skep.js"), { action: "reexec", target: "/rt/c/dist/skep.js" });
  assert.equal(reexecDecision("/rt/a/dist/skep.js", "/rt/b/dist/skep.js", "/rt/a/dist/skep.js").action, "stay");
  assert.equal(reexecDecision("/rt/a/dist/skep.js", "/rt/a/dist/skep.js", undefined).action, "stay");
  assert.equal(reexecDecision(null, "/rt/a/dist/skep.js", undefined).action, "stay");
});

test("a carry file is read only from a folder skep made, is removed with only that folder, and the variable is unset", () => {
  const file = putCarry({ open: null, sessions: [], reason: "r" });
  const env: Record<string, string | undefined> = { [CARRY_ENV]: file };
  assert.deepEqual(takeCarry(env), { open: null, sessions: [], reason: "r" });
  assert.equal(env[CARRY_ENV], undefined);
  assert.equal(existsSync(file), false);
  const foreign = mkdtempSync(join(tmpdir(), "not-skep-"));
  writeFileSync(join(foreign, "carry.json"), "{}");
  const env2: Record<string, string | undefined> = { [CARRY_ENV]: join(foreign, "carry.json") };
  assert.equal(takeCarry(env2), null);
  assert.equal(existsSync(join(foreign, "carry.json")), true, "a folder skep did not make is never removed");
  assert.equal(env2[CARRY_ENV], undefined);
});

test("the installed client is found beside the data dir's runtime", () => {
  const root = mkdtempSync(join(tmpdir(), "skep-rt-"));
  const dataDir = join(root, "v2");
  assert.equal(currentClient(dataDir), null);
  mkdirSync(join(root, "runtime", "current", "dist"), { recursive: true });
  writeFileSync(join(root, "runtime", "current", "dist", "skep.js"), "");
  assert.match(currentClient(dataDir) ?? "", /runtime\/current\/dist\/skep\.js$/);
});
