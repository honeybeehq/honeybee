/**
 * Warm-pool and git-image gates on a workstation CellService: the pool tops up
 * only while the daemon reports room on the Cells volume, and git images are
 * built only where the Cells volume can reflink.
 *
 * SAFETY: temp dirs only.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { CellService } from "../src/driver.ts";
import { listPoolMembers, repoKeyFor } from "../src/warmPool.ts";
import { commitOn, g, makeRig } from "./helpers.ts";

function service(rig: ReturnType<typeof makeRig>, opts: { cow: boolean; room: boolean; sha?: string }): CellService {
  return new CellService({
    cellsRoot: rig.cellsRoot,
    nodeKind: "workstation",
    gitImagesRoot: join(rig.root, "images"),
    cellsVolumeCow: opts.cow,
    warmPool: { targetFree: 1 },
    warmPoolRoom: () => opts.room,
    runtimeLive: () => false,
    resolveCell: (beeId) => ({ sandbox: false, provision: { beeId, originRepo: rig.origin.repo, sha: opts.sha ?? rig.origin.sha, wrapper: beeId, repoName: "fixture", cellId: beeId === "one" ? "a1b2c3d4e5f6" : "b1b2c3d4e5f6" } }),
  });
}

const poolMembers = (cellsRoot: string): string[] => {
  const root = join(cellsRoot, "_warmpool");
  if (!existsSync(root)) return [];
  return readdirSync(root).flatMap((repo) => readdirSync(join(root, repo)).filter((m) => m.startsWith("m-")));
};

const filesUnder = (dir: string): number => existsSync(dir) ? readdirSync(dir, { recursive: true }).length : 0;

async function until(check: () => boolean, what: string, ms = 30_000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!check()) {
    assert.ok(Date.now() < deadline, `timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

test("warm-pool-gates.1: no room means no pool member; no reflink means no git image", async () => {
  const rig = makeRig();
  const cells = service(rig, { cow: false, room: false });
  try {
    cells.prepare("one", 1, null, () => {});
    assert.ok(cells.cellOf("one"), "the Cell provisioned cold");
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.deepEqual(poolMembers(rig.cellsRoot), []);
    assert.equal(filesUnder(join(rig.root, "images")), 0, "no git image was built on a volume that cannot reflink");
  } finally {
    cells.dispose();
    rig.cleanup();
  }
});

test("warm-pool-gates.2: with room the pool builds a member, and a reflinking volume builds git images", async () => {
  const rig = makeRig();
  const cells = service(rig, { cow: true, room: true });
  try {
    cells.prepare("one", 1, null, () => {});
    assert.ok(cells.cellOf("one"));
    assert.ok(filesUnder(join(rig.root, "images")) > 0, "the git image path ran");
    await until(() => poolMembers(rig.cellsRoot).length > 0, "a pool member");
  } finally {
    cells.dispose();
    rig.cleanup();
  }
});

/** A commit on a side branch the origin's HEAD stays off, like Apiary's integrated tip. */
function pinAhead(rig: ReturnType<typeof makeRig>): string {
  g(rig.origin.repo, ["checkout", "-q", "-B", "integrated"]);
  const sha = commitOn(rig.origin.repo, "src/ahead.ts", "export const ahead = 1;\n", "integrated tip");
  g(rig.origin.repo, ["checkout", "-q", "main"]);
  return sha;
}

const memberShas = (rig: ReturnType<typeof makeRig>): string[] =>
  listPoolMembers(rig.cellsRoot, repoKeyFor(rig.origin.repo, "fixture")).map((m) => m.sha);

test("warm-pool-gates.3: after a spawn pinned ahead of the Cell base, the pool parks members at the pin", async () => {
  const rig = makeRig();
  const pinned = pinAhead(rig);
  const cells = service(rig, { cow: false, room: true, sha: pinned });
  try {
    cells.prepare("one", 1, null, () => {});
    await until(() => memberShas(rig).length > 0, "a pool member");
    assert.deepEqual(memberShas(rig), [pinned], "the member waits at the pinned sha, not the stale base");
  } finally {
    cells.dispose();
    rig.cleanup();
  }
});

test("warm-pool-gates.4: a restarted service seeds the pool target from the newest Cell's sha and advances the member there", async () => {
  const rig = makeRig();
  const before = service(rig, { cow: false, room: true });
  const pinned = pinAhead(rig);
  const after = service(rig, { cow: false, room: true });
  try {
    before.prepare("one", 1, null, () => {});
    await until(() => memberShas(rig).length > 0, "a pool member at the base");
    assert.deepEqual(memberShas(rig), [rig.origin.sha]);
    before.dispose();
    after.trackOrigins([{ originRepo: rig.origin.repo, repoName: "fixture", usedAt: Date.now(), spawnSha: pinned }]);
    await until(() => memberShas(rig)[0] === pinned, "the member advanced to the pin");
  } finally {
    before.dispose();
    after.dispose();
    rig.cleanup();
  }
});
