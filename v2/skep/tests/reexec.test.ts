import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { currentClient, reexecDecision } from "../src/reexec.ts";

test("a mismatch restarts into the installed runtime's client once, never in a loop", () => {
  assert.deepEqual(reexecDecision("/rt/b/dist/skep.js", "/rt/a/dist/skep.js", undefined), { action: "reexec", target: "/rt/b/dist/skep.js" });
  assert.equal(reexecDecision("/rt/b/dist/skep.js", "/rt/a/dist/skep.js", "/rt/a/dist/skep.js").action, "stay");
  assert.equal(reexecDecision("/rt/a/dist/skep.js", "/rt/a/dist/skep.js", undefined).action, "stay");
  assert.equal(reexecDecision(null, "/rt/a/dist/skep.js", undefined).action, "stay");
});

test("the installed client is found beside the data dir's runtime", () => {
  const root = mkdtempSync(join(tmpdir(), "skep-rt-"));
  const dataDir = join(root, "v2");
  assert.equal(currentClient(dataDir), null);
  mkdirSync(join(root, "runtime", "current", "dist"), { recursive: true });
  writeFileSync(join(root, "runtime", "current", "dist", "skep.js"), "");
  assert.match(currentClient(dataDir) ?? "", /runtime\/current\/dist\/skep\.js$/);
});
