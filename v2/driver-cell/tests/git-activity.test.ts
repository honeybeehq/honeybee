import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { provisionCell } from "../src/provision.ts";
import { CellGitActiveError, evictCellWrapper, gitActivity } from "../src/retention.ts";
import { makeRig } from "./helpers.ts";

const HOUR_AGO = () => new Date(Date.now() - 3_600_000);

function backdate(path: string, at: Date): void {
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) backdate(child, at);
    utimesSync(child, at, at);
  }
  utimesSync(path, at, at);
}

function quietCell(rig: ReturnType<typeof makeRig>) {
  const cell = provisionCell(rig.cellsRoot, { beeId: "bee-1", originRepo: rig.origin.repo, sha: rig.origin.sha, wrapper: "bee-1", repoName: "fixture", cellId: "c1" }, "cmd-1", { disableCow: true });
  backdate(join(cell.paths.spaceDir, ".git"), HOUR_AGO());
  return cell;
}

test("git-activity.1 (HON-59): each of git's in-progress markers holds a Cell, at inspection and at the rename; with none left it evicts", () => {
  const rig = makeRig();
  try {
    const cell = quietCell(rig);
    const git = join(cell.paths.spaceDir, ".git");
    assert.equal(gitActivity(cell.paths.spaceDir, Date.now() - 5 * 60_000), null, "a quiet Cell");
    for (const marker of ["index.lock", "HEAD.lock", "packed-refs.lock", "gc.pid", "refs/heads/feature.lock", "objects/pack/tmp_pack_x1", "objects/incoming-x2", "objects/maintenance.lock", "objects/info/commit-graphs/commit-graph-chain.lock"]) {
      const path = join(git, marker);
      if (marker.startsWith("objects/incoming-")) mkdirSync(path);
      else {
        mkdirSync(join(path, ".."), { recursive: true });
        writeFileSync(path, "");
      }
      assert.equal(gitActivity(cell.paths.spaceDir, null), `.git/${marker}`, marker);
      assert.throws(() => evictCellWrapper(rig.cellsRoot, cell.paths.wrapperDir), CellGitActiveError, marker);
      assert.equal(existsSync(cell.paths.wrapperDir), true, marker);
      rmSync(path, { recursive: true, force: true });
    }
    assert.ok(evictCellWrapper(rig.cellsRoot, cell.paths.wrapperDir), "with no marker left the Cell evicts");
  } finally {
    rig.cleanup();
  }
});

test("git-activity.2 (HON-59): a write to the git directory inside the quiet window holds a Cell when a window is asked for, and only then", () => {
  const rig = makeRig();
  try {
    const cell = quietCell(rig);
    const quietSince = Date.now() - 5 * 60_000;
    assert.equal(gitActivity(cell.paths.spaceDir, quietSince), null);
    writeFileSync(join(cell.paths.spaceDir, ".git", "COMMIT_EDITMSG"), "a commit waiting on its editor\n");
    assert.equal(gitActivity(cell.paths.spaceDir, quietSince), ".git/COMMIT_EDITMSG");
    assert.equal(gitActivity(cell.paths.spaceDir, null), null, "no window: markers only");
    assert.throws(() => evictCellWrapper(rig.cellsRoot, cell.paths.wrapperDir, { quietSince }), CellGitActiveError);
    backdate(join(cell.paths.spaceDir, ".git"), HOUR_AGO());
    mkdirSync(join(cell.paths.spaceDir, ".git", "objects", "ab"), { recursive: true });
    assert.equal(gitActivity(cell.paths.spaceDir, quietSince), ".git/objects/ab", "loose objects of a small fetch");
    backdate(join(cell.paths.spaceDir, ".git"), HOUR_AGO());
    assert.ok(evictCellWrapper(rig.cellsRoot, cell.paths.wrapperDir, { quietSince }));
  } finally {
    rig.cleanup();
  }
});
