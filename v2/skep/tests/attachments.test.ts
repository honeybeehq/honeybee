import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { pastedImages, splitPastedPaths } from "../src/attachments.ts";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), "skep-attach-test-"));
  writeFileSync(join(dir, "CleanShot 2026-12-04 at 07.50.59.png"), PNG);
  writeFileSync(join(dir, "it's.png"), PNG);
  writeFileSync(join(dir, "notes.txt"), "hello");
  writeFileSync(join(dir, "fake.png"), "not an image");
  return dir;
}

test("pasted paths split like a shell: escaped spaces, quotes, file URLs, home", () => {
  assert.deepEqual(splitPastedPaths("/a/CleanShot\\ 2026-12-04\\ at\\ 07.50.59.png"), ["/a/CleanShot 2026-12-04 at 07.50.59.png"]);
  assert.deepEqual(splitPastedPaths(`'/a/b c.png' "/a/d \\"e\\".png"`), ["/a/b c.png", '/a/d "e".png']);
  assert.deepEqual(splitPastedPaths("file:///a/b%20c.png\n"), ["/a/b c.png"]);
  assert.ok(splitPastedPaths("~/x.png")?.[0]?.endsWith("/x.png"));
  assert.equal(splitPastedPaths("look at /a/b.png"), null);
  assert.equal(splitPastedPaths("'/a/unclosed.png"), null);
  assert.equal(splitPastedPaths("relative.png"), null);
});

test("only existing image files become attachments; other text stays text", () => {
  const dir = folder();
  const shot = join(dir, "CleanShot 2026-12-04 at 07.50.59.png");
  const escaped = shot.replace(/ /g, "\\ ");
  assert.deepEqual(pastedImages(escaped), { kind: "images", images: [{ path: shot, name: "CleanShot 2026-12-04 at 07.50.59.png" }] });
  assert.equal(pastedImages(`"${shot}"`).kind, "images");
  assert.equal(pastedImages(`'${join(dir, "it")}'\\''s.png'`).kind, "images");
  assert.equal(pastedImages(pathToFileURL(shot).href).kind, "images");
  assert.equal((pastedImages(`${escaped} ${escaped}`) as { images: unknown[] }).images.length, 2);
  assert.deepEqual(pastedImages(join(dir, "notes.txt")), { kind: "text" });
  assert.deepEqual(pastedImages(`${escaped} ${join(dir, "notes.txt")}`), { kind: "text" });
  assert.deepEqual(pastedImages(dir), { kind: "text" });
  assert.deepEqual(pastedImages("hello world"), { kind: "text" });
  assert.equal(pastedImages(join(dir, "missing.png")).kind, "unreadable");
  assert.equal(pastedImages(join(dir, "fake.png")).kind, "unreadable");
});
