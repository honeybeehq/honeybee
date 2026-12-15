/**
 * Spawn-time spans from provisioning: every step reports its duration, the
 * git-image outcome is hit / refresh / off, a replay reports itself, and the
 * tracked-file count comes from the index header.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { platform } from "node:os";
import { join } from "node:path";
import { probeCow } from "../src/cow.ts";
import { gitImagesRootForCells } from "../src/gitImage.ts";
import { indexEntryCount } from "../src/layout.ts";
import { provisionCell, type ProvisionRequest } from "../src/provision.ts";
import { makeRig } from "./helpers.ts";

const COW_AVAILABLE = (() => {
  if (platform() !== "darwin" && platform() !== "linux") return false;
  const rig = makeRig();
  try {
    return probeCow(join(rig.origin.repo, ".git"), rig.cellsRoot);
  } finally {
    rig.cleanup();
  }
})();

function request(rig: ReturnType<typeof makeRig>, beeId: string): ProvisionRequest {
  const cellId = Buffer.from(beeId).toString("hex").padEnd(12, "0").slice(0, 12);
  return { beeId, originRepo: rig.origin.repo, sha: rig.origin.sha, wrapper: beeId, repoName: "fixture", cellId };
}

test("provision-timing.1: a clone provision times each step; a replay reports replayed; the index counts tracked files", () => {
  const rig = makeRig();
  try {
    const cell = provisionCell(rig.cellsRoot, request(rig, "bee-a"), "op-a", { disableCow: true });
    const t = cell.timing!;
    assert.equal(t.copyMode, "clone");
    assert.equal(t.gitImage, "off");
    assert.equal(t.poolHit, false);
    assert.equal(t.replayed, false);
    assert.equal(t.ms.gitImage, null);
    for (const step of ["packCopy", "hygiene", "checkout", "warm"] as const) assert.ok((t.ms[step] ?? -1) >= 0, `${step} timed`);
    assert.equal(t.ms.restore, null);
    assert.equal(indexEntryCount(cell.paths.spaceDir), 2);
    assert.equal(indexEntryCount(join(rig.root, "nowhere")), null);

    const again = provisionCell(rig.cellsRoot, request(rig, "bee-a"), "op-a2", { disableCow: true });
    assert.equal(again.replayed, true);
    assert.equal(again.timing?.replayed, true);
    assert.equal(again.timing?.ms.checkout, null);
  } finally {
    rig.cleanup();
  }
});

test("provision-timing.2: a git-image miss resolved in the worker is a refresh; the next Cell is a hit", { skip: !COW_AVAILABLE }, () => {
  const rig = makeRig();
  try {
    const imagesRoot = gitImagesRootForCells(rig.cellsRoot);
    const first = provisionCell(rig.cellsRoot, request(rig, "bee-1"), "op-1", { gitImagesRoot: imagesRoot });
    assert.equal(first.timing?.copyMode, "image-cow");
    assert.equal(first.timing?.gitImage, "refresh");
    assert.ok((first.timing?.ms.gitImage ?? -1) >= 0);
    const second = provisionCell(rig.cellsRoot, request(rig, "bee-2"), "op-2", { gitImagesRoot: imagesRoot });
    assert.equal(second.timing?.gitImage, "hit");
    assert.ok((second.timing?.ms.packCopy ?? -1) >= 0, "an image placement times its pack copy apart from the image lookup");
  } finally {
    rig.cleanup();
  }
});
