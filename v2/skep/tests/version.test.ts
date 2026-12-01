import assert from "node:assert/strict";
import { test } from "node:test";
import { versionLine } from "../src/version.ts";

test("--version names the commit the bundle was built from, and says when the tree was dirty or it runs from source", () => {
  assert.equal(versionLine({ version: "0.0.1-dev.1eaf69a63ded", sourceRevision: "1eaf69a63ded36763bf9b76a2a4a2e58702f8e5e", dirty: false }), "skep 0.0.1-dev.1eaf69a63ded built from commit 1eaf69a63ded36763bf9b76a2a4a2e58702f8e5e");
  assert.match(versionLine({ version: "v", sourceRevision: "abc", dirty: true }), /with uncommitted changes$/);
  assert.match(versionLine(null), /run from source/);
});
