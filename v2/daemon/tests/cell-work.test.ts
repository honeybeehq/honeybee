/**
 * Cell work bundles in the REAL daemon: a dirty stopped Cell (an unlanded
 * commit, a modified tracked file, a staged file, an untracked file, ignored
 * build output) is planned `evict` with its work measured, the dry run
 * writes nothing, apply saves a verified bundle under cell-work/ and parks the
 * checkout, and a message revives the bee into a checkout whose status, diff,
 * refs and HEAD read as they did; a 2 GiB untracked file holds the Cell as
 * work_over_cap with the path named on the row; cell.keep.remove clears kept
 * files of an evicted Cell; the pass deletes keeps and bundles past their
 * windows. Temp dirs and stub agents only.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { g, makeOrigin } from "../../driver-cell/tests/helpers.ts";
import { DAEMON_CAPABILITIES, RPC_VERBS, type CellEvictResult, type CellGcResult, type DeployInfoResult, type CellKeepRemoveResult, type CellWorkRewriteResult, type CellWorkVerifyAllResult, type CellWorkVerifyResult, type MailboxResult, type SendRpcResult, type SpawnResult, type ViewResult } from "../src/protocol.ts";
import type { RpcClient } from "../../cli/src/client.ts";
import { makeDaemonDir, startDaemon, waitFor, type DaemonHandle } from "./helpers.ts";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { measureDirectoryBytes } from "../../driver-cell/src/retention.ts";

const here = dirname(fileURLToPath(import.meta.url));
const CELL_AGENT_PATH = join(here, "..", "..", "driver-cell", "test-agent", "agent.mjs");
const PARK_THEN_CRASH = join(here, "fixtures", "park-then-crash.ts");
const GIB = 1024 ** 3;

function makeRig(retention: Record<string, unknown>) {
  const root = mkdtempSync(join(tmpdir(), "hb-v2-work-"));
  const origin = makeOrigin(root);
  writeFileSync(join(origin.repo, ".gitignore"), "artifacts/\n");
  g(origin.repo, ["add", ".gitignore"]);
  g(origin.repo, ["commit", "-q", "-m", "ignores"]);
  origin.sha = g(origin.repo, ["rev-parse", "HEAD"]);
  const cellsRoot = join(root, "cells");
  mkdirSync(cellsRoot, { recursive: true });
  const { dir, cleanup } = makeDaemonDir({
    bootHangTimeoutMs: 60_000,
    cells: { root: cellsRoot, retention },
    agents: {
      cellstub: {
        command: process.execPath,
        args: [CELL_AGENT_PATH],
        adapter: "stub",
        env: {
          GIT_AUTHOR_NAME: "cell-bee", GIT_AUTHOR_EMAIL: "bee@hive.invalid",
          GIT_COMMITTER_NAME: "cell-bee", GIT_COMMITTER_EMAIL: "bee@hive.invalid",
          GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null",
        },
      },
    },
  });
  return { dir, root, cellsRoot, origin, workRoot: join(root, "cell-work"), keepRoot: join(root, "cell-keep"), cleanup: () => { cleanup(); rmSync(root, { recursive: true, force: true }); } };
}

async function spawnIdle(client: RpcClient, name: string, originRepo: string): Promise<{ beeId: string; view: ViewResult }> {
  const spawned = await client.request<SpawnResult>("spawn", { name, agent: "cellstub", substrate: "cell", cell: { originRepo } });
  const view = await waitFor(async () => {
    const v = await client.request<ViewResult>("view", { beeId: spawned.beeId });
    return v.view.runtimeState === "idle" && v.cell ? v : null;
  }, `${name} idle`, 60_000);
  return { beeId: spawned.beeId, view };
}

async function stopped(client: RpcClient, beeId: string): Promise<void> {
  await client.request("stop", { beeId });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId })).view.runtimeState === "stopped", "stopped");
}

async function revive(client: RpcClient, beeId: string): Promise<ViewResult> {
  const sent = await client.request<SendRpcResult>("send", { beeId, body: "back to work" });
  await waitFor(async () => {
    const { messages } = await client.request<MailboxResult>("mailbox", { beeId });
    return messages.find((m) => m.id === sent.messageId)?.deliveredAt != null;
  }, "delivered after re-provision", 90_000);
  return client.request<ViewResult>("view", { beeId });
}

function snapshot(space: string) {
  let branch: string | null = null;
  try { branch = g(space, ["symbolic-ref", "HEAD"]); } catch { branch = null; }
  return {
    status: g(space, ["status", "--porcelain=v1", "-z", "--untracked-files=normal"]),
    refs: g(space, ["for-each-ref", "--format=%(refname) %(objectname)", "refs/heads"]),
    head: g(space, ["rev-parse", "HEAD"]),
    branch,
    diff: g(space, ["diff"]),
    cached: g(space, ["diff", "--cached"]),
    stashes: g(space, ["stash", "list", "--format=%H %gd %gs"]),
  };
}

function makeWork(space: string): void {
  writeFileSync(join(space, "README.md"), "# parked idea\n");
  g(space, ["stash", "push", "-q", "-m", "parked idea"]);
  g(space, ["checkout", "-q", "-b", "feat"]);
  writeFileSync(join(space, "feature.ts"), "export const feature = true;\n");
  g(space, ["add", "feature.ts"]);
  g(space, ["commit", "-q", "-m", "feature"]);
  writeFileSync(join(space, "src", "app.ts"), "export const version = 2;\n");
  writeFileSync(join(space, "staged.txt"), "staged\n");
  g(space, ["add", "staged.txt"]);
  writeFileSync(join(space, "notes.md"), "draft\n");
  mkdirSync(join(space, "artifacts"));
  writeFileSync(join(space, "artifacts", "out.js"), "ignored output\n");
}

function makeThreeKindsOfWork(space: string, origin: string): { commit: string } {
  g(space, ["checkout", "-q", "-b", "unpushed"]);
  writeFileSync(join(space, "feature.ts"), "export const feature = true;\n");
  g(space, ["add", "feature.ts"]);
  g(space, ["commit", "-q", "-m", "unpushed feature"]);
  const commit = g(space, ["rev-parse", "HEAD"]);
  g(origin, ["fetch", "-q", space, "unpushed"]);
  writeFileSync(join(space, "src", "app.ts"), "export const version = 2;\n");
  writeFileSync(join(space, "notes.md"), "draft\n");
  return { commit };
}

function auditPayloads(dir: string, kind: string): Array<Record<string, unknown>> {
  const db = new DatabaseSync(join(dir, "core.sqlite3"), { readOnly: true });
  try {
    return (db.prepare("SELECT payload FROM audit WHERE kind = ? ORDER BY seq").all(kind) as Array<{ payload: string }>).map((r) => JSON.parse(r.payload) as Record<string, unknown>);
  } finally {
    db.close();
  }
}

function setRetention(dir: string, retention: Record<string, unknown>): void {
  const configPath = join(dir, "config.json");
  const current = JSON.parse(readFileSync(configPath, "utf8")) as { cells: Record<string, unknown> };
  writeFileSync(configPath, JSON.stringify({ ...current, cells: { ...current.cells, retention } }));
}

async function underPressure(rig: ReturnType<typeof makeRig>, retention: Record<string, unknown>): Promise<DaemonHandle> {
  const used = measureDirectoryBytes(rig.cellsRoot);
  const volume = used + 64 * 1024;
  setRetention(rig.dir, { ...retention, minFreeBytes: volume - 1 });
  return startDaemon(rig.dir, { env: { HIVE_TEST_CELL_VOLUME_BYTES: String(volume), HIVE_TEST_CELL_DISK_CHECK_MS: "200", HIVE_TEST_CELL_PRESSURE_RETRY_MS: "300" } });
}

const gc = (client: RpcClient, params: Record<string, unknown> = {}) => client.request<CellGcResult>("cell.gc", params, 180_000);
const itemFor = (r: CellGcResult, beeId: string) => r.items.find((i) => i.beeId === beeId)!;

test("cell-work.0: the verb and capability are published", () => {
  assert.ok(RPC_VERBS.includes("cell.keep.remove"));
  assert.ok(RPC_VERBS.includes("cell.work.verify"));
  assert.ok(RPC_VERBS.includes("cell.work.rewrite"));
  assert.ok((DAEMON_CAPABILITIES as readonly string[]).includes("cell.work.v1"));
});

test("cell-work.1: a dirty stopped Cell is evicted with its work bundled and revives byte-identical; ignored output rides cell-keep", { timeout: 300_000 }, async () => {
  const rig = makeRig({ enabled: false, stoppedAfterDays: 0, archivedAfterDays: 0 });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(rig.dir);
    const client = await daemon.client();
    const bee = await spawnIdle(client, "worker", rig.origin.repo);
    const space = bee.view.bee!.cwd;
    const cellId = bee.view.cell!.id;
    makeWork(space);
    await stopped(client, bee.beeId);
    const before = snapshot(space);

    const plan = await gc(client);
    const planned = itemFor(plan, bee.beeId);
    assert.equal(planned.verdict, "evict");
    assert.equal(planned.reason, "stopped_age");
    assert.equal(planned.report?.uncommitted, true);
    assert.equal(planned.report?.unpushed, true);
    assert.equal(planned.report?.stashed, true, "a stash is work the bundle carries, not a hold");
    assert.deepEqual({ commits: planned.work?.commits, stashes: planned.work?.stashes, paths: planned.work?.paths, modified: planned.work?.modified, untracked: planned.work?.untracked, bundled: planned.work?.bundled }, { commits: 1, stashes: 1, paths: 3, modified: 2, untracked: 1, bundled: true });
    assert.equal(plan.policy.workBundle, true);
    assert.deepEqual(plan.stale, { keeps: [], bundles: [] });
    assert.equal(existsSync(rig.workRoot), false, "a dry run writes no bundle");
    assert.deepEqual(snapshot(space), before, "a dry run changes nothing");

    const applied = await gc(client, { dryRun: false });
    const outcome = applied.outcomes!.find((o) => o.beeId === bee.beeId)!;
    assert.equal(outcome.status, "evicted");
    assert.deepEqual({ commits: outcome.workBundle?.commits, paths: outcome.workBundle?.paths }, { commits: 1, paths: 3 });
    assert.ok((outcome.workBundle?.bytes ?? 0) > 0 && (outcome.workBundle?.bytes ?? 0) < 20_000, `a few KB: ${outcome.workBundle?.bytes}`);
    assert.deepEqual(outcome.keptPaths, ["artifacts"]);
    assert.equal(existsSync(dirname(space)), false, "the checkout is gone");
    assert.equal(existsSync(join(rig.workRoot, `${cellId}.bundle`)), true);
    assert.equal(existsSync(join(rig.workRoot, `${cellId}.json`)), true);
    assert.equal(existsSync(join(rig.keepRoot, bee.view.cell!.spaceName, "artifacts", "out.js")), true);
    const evicted = await client.request<ViewResult>("view", { beeId: bee.beeId });
    assert.equal(evicted.cell?.state, "evicted");
    assert.equal(evicted.cell?.evictedHead, before.head);
    assert.ok(evicted.cell?.workBundleAt != null && evicted.cell.workBundleSha != null && (evicted.cell.workBundleBytes ?? 0) > 0, "the row carries the bundle");
    assert.equal(evicted.cell?.holdReason, null);
    const log = () => readFileSync(join(rig.dir, "hived.log"), "utf8");
    assert.match(log(), /cell\.work\.bundled cell=.* commits=1 paths=3/);
    assert.match(log(), /cell\.retention\.evicted .*work_bundle=\d+ work_commits=1 work_paths=3/);

    const verified = await client.request<CellWorkVerifyResult>("cell.work.verify", { beeId: bee.beeId }, 120_000);
    assert.equal(verified.status, "ok", verified.problems.join("; "));
    assert.deepEqual({ commits: verified.commits, paths: verified.paths, stashes: verified.stashes, connectivity: verified.connectivity, missing: verified.prerequisites.missing }, { commits: 1, paths: 3, stashes: 1, connectivity: true, missing: [] });
    assert.ok(verified.refs.every((r) => r.ok) && verified.refs.some((r) => r.ref === "refs/heads/feat" && r.source === "bundle") && verified.refs.some((r) => r.ref === "refs/hive/stash/0"), JSON.stringify(verified.refs));
    assert.equal(verified.workTree.ok, true);
    assert.equal(existsSync(dirname(space)), false, "verifying restores into a throwaway directory, never the Cell");
    assert.equal((await client.request<ViewResult>("view", { beeId: bee.beeId })).cell?.state, "evicted");

    const revived = await revive(client, bee.beeId);
    assert.equal(revived.cell?.state, "active");
    const after = snapshot(space);
    for (const key of ["status", "refs", "head", "branch", "diff", "cached", "stashes"] as const) assert.equal(after[key], before[key], key);
    assert.match(after.stashes, /stash@\{0\} On \(no branch\): parked idea/);
    assert.equal(readFileSync(join(space, "artifacts", "out.js"), "utf8"), "ignored output\n", "kept ignored output came back");
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).cell?.workBundleAt == null, "bundle reference cleared", 30_000);
    assert.equal(existsSync(join(rig.workRoot, `${cellId}.bundle`)), false, "a verified restore drops the bundle");
    assert.match(log(), /cell\.work\.restored bee=.* commits=1 paths=3/);
    assert.match(log(), /cell\.work\.dropped cell=.* why=restored/);
    assert.equal((await client.request<CellWorkVerifyResult>("cell.work.verify", { beeId: bee.beeId }, 120_000)).status, "no_bundle");
    assert.equal((await gc(client)).stale?.bundles.length, 0);
  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});

test("cell-work.2: a 2 GiB untracked file holds the Cell as work_over_cap, named on the row and in the plan; cell.keep.remove clears an evicted Cell's kept files", { timeout: 300_000 }, async () => {
  const rig = makeRig({ enabled: false, stoppedAfterDays: 0, archivedAfterDays: 0 });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(rig.dir);
    const client = await daemon.client();
    const big = await spawnIdle(client, "big", rig.origin.repo);
    const bigSpace = big.view.bee!.cwd;
    writeFileSync(join(bigSpace, "note.txt"), "small\n");
    const fd = openSync(join(bigSpace, "huge.bin"), "w");
    writeSync(fd, Buffer.from("end"), 0, 3, 2 * GIB - 3);
    closeSync(fd);
    const kept = await spawnIdle(client, "kept", rig.origin.repo);
    const keptSpace = kept.view.bee!.cwd;
    writeFileSync(join(keptSpace, "notes.md"), "draft\n");
    mkdirSync(join(keptSpace, "artifacts"));
    writeFileSync(join(keptSpace, "artifacts", "out.js"), "ignored output\n");
    await stopped(client, big.beeId);
    await stopped(client, kept.beeId);

    const plan = await gc(client);
    const held = itemFor(plan, big.beeId);
    assert.equal(held.verdict, "hold");
    assert.equal(held.reason, "work_over_cap");
    assert.equal(held.work?.bundled, false);
    assert.equal(held.work?.capturedBytes, 2 * GIB + 6);
    assert.deepEqual(held.work?.largest[0], { path: "huge.bin", bytes: 2 * GIB });
    const row = (await client.request<ViewResult>("view", { beeId: big.beeId })).cell!;
    assert.equal(row.holdReason, "work_over_cap");
    assert.equal(row.holdDetail?.maxBytes, GIB);
    assert.equal(row.holdDetail?.capturedBytes, 2 * GIB + 6);
    assert.deepEqual(row.holdDetail?.largest[0], { path: "huge.bin", bytes: 2 * GIB });
    assert.equal(itemFor(plan, kept.beeId).verdict, "evict");

    const applied = await gc(client, { dryRun: false });
    assert.equal(applied.outcomes!.some((o) => o.beeId === big.beeId), false, "a held Cell is never applied");
    const settled = itemFor(applied, big.beeId);
    assert.equal(settled.reason, "work_over_cap");
    assert.equal(settled.work, null, "settled from the judgment, not inspected again");
    assert.deepEqual(settled.holdDetail?.largest[0], { path: "huge.bin", bytes: 2 * GIB }, "the item still names the paths from the row");
    assert.deepEqual((await client.request<ViewResult>("view", { beeId: big.beeId })).cell?.holdDetail?.largest[0], { path: "huge.bin", bytes: 2 * GIB }, "the row keeps its detail");
    assert.equal(existsSync(join(bigSpace, "huge.bin")), true);
    assert.equal(existsSync(join(bigSpace, ".git")), true);
    assert.equal(applied.outcomes!.find((o) => o.beeId === kept.beeId)?.status, "evicted");
    assert.equal(existsSync(join(rig.keepRoot, kept.view.cell!.spaceName, "artifacts", "out.js")), true);

    const removed = await client.request<CellKeepRemoveResult>("cell.keep.remove", { beeId: kept.beeId });
    assert.deepEqual(removed.removed.map((k) => [k.spaceName, k.beeId]), [[kept.view.cell!.spaceName, kept.beeId]]);
    assert.deepEqual(removed.skipped, []);
    assert.equal(existsSync(join(rig.keepRoot, kept.view.cell!.spaceName)), false);
    assert.equal(existsSync(join(rig.keepRoot, `${kept.view.cell!.spaceName}.json`)), false);
    const again = await client.request<CellKeepRemoveResult>("cell.keep.remove", { beeId: kept.beeId });
    assert.deepEqual(again, { removed: [], skipped: [{ spaceName: kept.view.cell!.spaceName, reason: "nothing_kept" }] });
    const all = await client.request<CellKeepRemoveResult>("cell.keep.remove", { all: true });
    assert.deepEqual(all, { removed: [], skipped: [] });

    const revived = await revive(client, kept.beeId);
    assert.equal(revived.cell?.state, "active");
    assert.equal(g(keptSpace, ["status", "--porcelain"]), "?? notes.md", "the work came back; the removed kept files did not");
    assert.equal(existsSync(join(keptSpace, "artifacts")), false);
  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});

test("cell-work.3: the pass deletes kept files and unrestored bundles past their windows and reports them; a dry run only plans", { timeout: 300_000 }, async () => {
  const rig = makeRig({ enabled: false, stoppedAfterDays: 0, archivedAfterDays: 0, keepDays: 0, workBundleKeepDays: 0 });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(rig.dir);
    const client = await daemon.client();
    const bee = await spawnIdle(client, "stale", rig.origin.repo);
    const space = bee.view.bee!.cwd;
    const cellId = bee.view.cell!.id;
    writeFileSync(join(space, "notes.md"), "draft\n");
    mkdirSync(join(space, "artifacts"));
    writeFileSync(join(space, "artifacts", "out.js"), "ignored output\n");
    await stopped(client, bee.beeId);
    const dry = await gc(client);
    assert.equal(itemFor(dry, bee.beeId).verdict, "evict");
    assert.deepEqual(dry.stale, { keeps: [], bundles: [] }, "nothing is stale before the eviction");
    assert.equal(existsSync(rig.workRoot), false, "a dry run writes nothing");

    const applied = await gc(client, { dryRun: false });
    const outcome = applied.outcomes!.find((o) => o.beeId === bee.beeId)!;
    assert.equal(outcome.status, "evicted");
    assert.deepEqual(outcome.keptPaths, ["artifacts"]);
    assert.ok((outcome.workBundle?.bytes ?? 0) > 0, "the work was bundled before the park");
    assert.deepEqual(applied.stale?.keeps.map((k) => [k.beeId, k.status, k.reason]), [[bee.beeId, "removed", null]], "a zero-day window: the same pass deletes the keep");
    assert.deepEqual(applied.stale?.bundles.map((b) => [b.cellId, b.status, b.reason]), [[cellId, "removed", null]], "and the bundle");
    assert.equal(existsSync(join(rig.workRoot, `${cellId}.bundle`)), false);
    assert.equal(readdirSync(rig.keepRoot).length, 0);
    assert.equal((await client.request<ViewResult>("view", { beeId: bee.beeId })).cell?.workBundleAt, null, "the row no longer claims a bundle");
    const log = readFileSync(join(rig.dir, "hived.log"), "utf8");
    assert.match(log, /cell\.keep\.removed space=/);
    assert.match(log, /cell\.work\.dropped cell=.* why=window_elapsed/);
  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});

test("cell-work.4: a crash between the park and the registry flip loses nothing: the row still names its bundle, the next runtime start restores the work", { timeout: 300_000 }, async () => {
  const rig = makeRig({ enabled: false, stoppedAfterDays: 0, archivedAfterDays: 0 });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(rig.dir);
    let client = await daemon.client();
    const bee = await spawnIdle(client, "crash", rig.origin.repo);
    const space = bee.view.bee!.cwd;
    const cellId = bee.view.cell!.id;
    makeWork(space);
    await stopped(client, bee.beeId);
    const before = snapshot(space);
    await daemon.stop();
    daemon = null;

    const crashed = spawnSync(process.execPath, [PARK_THEN_CRASH, join(rig.dir, "core.sqlite3"), rig.cellsRoot, cellId], { encoding: "utf8", env: { ...process.env, HIVE_NO_KEYCHAIN: "1" } });
    assert.equal(crashed.signal, "SIGKILL", `the pass died inside the registry write:\n${crashed.stdout}\n${crashed.stderr}`);
    assert.match(crashed.stdout, /cell\.work\.bundled cell=.* commits=1 paths=3/);
    assert.match(crashed.stdout, /parked .*; dying before the registry flips the row/);
    assert.equal(existsSync(dirname(space)), false, "the wrapper was parked");
    assert.ok(readdirSync(join(rig.cellsRoot, "_evicting")).length > 0, "…and waits under _evicting/");
    assert.equal(existsSync(join(rig.workRoot, `${cellId}.bundle`)), true, "the bundle is on disk");

    daemon = await startDaemon(rig.dir);
    client = await daemon.client();
    const row = (await client.request<ViewResult>("view", { beeId: bee.beeId })).cell!;
    assert.equal(row.state, "active", "the crash left the row un-flipped");
    assert.ok(row.workBundleAt != null && row.workBundleSha != null, "but it names its bundle, recorded before the park");
    await waitFor(() => !existsSync(join(rig.cellsRoot, "_evicting")) || readdirSync(join(rig.cellsRoot, "_evicting")).length === 0, "boot swept the parked wrapper", 30_000);

    const revived = await revive(client, bee.beeId);
    assert.equal(revived.cell?.state, "active");
    const after = snapshot(space);
    for (const key of ["status", "refs", "head", "branch", "diff", "cached", "stashes"] as const) assert.equal(after[key], before[key], key);
    assert.equal(readFileSync(join(space, "artifacts", "out.js"), "utf8"), "ignored output\n", "kept ignored output came back too");
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).cell?.workBundleAt == null, "bundle reference cleared", 30_000);
    assert.equal(existsSync(join(rig.workRoot, `${cellId}.bundle`)), false);
    assert.match(readFileSync(join(rig.dir, "hived.log"), "utf8"), /cell\.work\.restored bee=.* commits=1 paths=3/);
  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});

test("cell-work.5: mode=plan makes the scheduled pass a dry run that still logs and audits its plan; a tiny inspection budget holds the rest as pass_limit; hive cell gc is never cut", { timeout: 300_000 }, async () => {
  const rig = makeRig({ enabled: true, stoppedAfterDays: 0, archivedAfterDays: 0, intervalHours: 200 / 3_600_000, mode: "plan", inspectBudgetSeconds: 0.001 });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(rig.dir, { env: { HIVE_TEST_RETENTION_INITIAL_DELAY_MS: "1500" } });
    const client = await daemon.client();
    const bee = await spawnIdle(client, "planned", rig.origin.repo);
    const space = bee.view.bee!.cwd;
    makeWork(space);
    await stopped(client, bee.beeId);
    const log = () => readFileSync(join(rig.dir, "hived.log"), "utf8");
    await waitFor(() => /cell\.retention\.plan dry_run=true kind=scheduled .*mode=plan/.test(log()), "a scheduled dry run", 60_000);
    await waitFor(() => /cell\.retention\.pass kind=scheduled outcome=dry_run/.test(log()), "…recorded as dry_run", 30_000);
    assert.equal(existsSync(join(space, ".git")), true, "nothing was evicted");
    assert.equal(existsSync(rig.workRoot), false, "no bundle was written");
    assert.doesNotMatch(log(), /cell\.retention\.evicted/);
    const scheduled = /cell\.retention\.plan dry_run=true kind=scheduled [^\n]*budget_cut=(\d+)/.exec(log());
    assert.ok(scheduled && Number(scheduled[1]) >= 1, `the 1 ms budget cut the candidate: ${scheduled?.[0]}`);

    const manual = await gc(client);
    assert.equal(manual.policy.mode, "plan");
    assert.equal(itemFor(manual, bee.beeId).verdict, "evict", "a manual plan is never cut by the budget");
    assert.equal(manual.totals.budgetCut, 0);
    assert.equal(manual.totals.workCells, 1);
    assert.equal(manual.totals.workCommits, 1);
    assert.ok((manual.totals.workCapturedBytes ?? 0) > 0);
    const applied = await gc(client, { dryRun: false });
    assert.equal(applied.outcomes!.find((o) => o.beeId === bee.beeId)?.status, "evicted", "hive cell gc --apply is the operator's explicit act and still applies");
  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});

test("cell-work.6: a bundle whose prerequisite the origin lost is named in every plan, rewrite reports it unrestorable, verify --all counts it, and the revive still provisions at the landing target", { timeout: 300_000 }, async () => {
  const rig = makeRig({ enabled: false, stoppedAfterDays: 0, archivedAfterDays: 0 });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(rig.dir);
    const client = await daemon.client();
    const sound = await spawnIdle(client, "sound", rig.origin.repo);
    makeWork(sound.view.bee!.cwd);
    await stopped(client, sound.beeId);
    const m2 = g(rig.origin.repo, ["rev-parse", "main"]);
    writeFileSync(join(rig.origin.repo, "later.txt"), "main moves on\n");
    g(rig.origin.repo, ["add", "later.txt"]);
    g(rig.origin.repo, ["commit", "-q", "-m", "m3"]);
    const m3 = g(rig.origin.repo, ["rev-parse", "main"]);
    const lost = await spawnIdle(client, "lost work", rig.origin.repo);
    const lostSpace = lost.view.bee!.cwd;
    assert.equal(g(lostSpace, ["rev-parse", "HEAD"]), m3);
    writeFileSync(join(lostSpace, "notes.md"), "draft\n");
    await stopped(client, lost.beeId);
    const applied = await gc(client, { dryRun: false });
    assert.deepEqual(applied.outcomes!.filter((o) => o.status === "evicted").map((o) => o.beeId).sort(), [lost.beeId, sound.beeId].sort());
    const lostRow = (await client.request<ViewResult>("view", { beeId: lost.beeId })).cell!;
    assert.ok(lostRow.workBundleAt != null);

    g(rig.origin.repo, ["reset", "-q", "--hard", m2]);
    g(rig.origin.repo, ["reflog", "expire", "--expire=now", "--expire-unreachable=now", "--all"]);
    g(rig.origin.repo, ["gc", "-q", "--prune=now"]);
    assert.throws(() => g(rig.origin.repo, ["cat-file", "-e", `${m3}^{commit}`]), "the prerequisite is pruned from the origin");

    const plan = await gc(client);
    const lostEntry = plan.stale?.bundles.find((b) => b.cellId === lostRow.id);
    assert.equal(lostEntry?.restorable, false);
    assert.deepEqual(lostEntry?.missingPrerequisites, [m3]);
    assert.equal(lostEntry?.beeName, "lost work");
    assert.equal(plan.stale?.bundles.find((b) => b.beeId === sound.beeId)?.restorable, true);
    assert.match(readFileSync(join(rig.dir, "hived.log"), "utf8"), /cell\.work\.unrestorable cell=.* missing=\[/);

    const rewrite = await client.request<CellWorkRewriteResult>("cell.work.rewrite", { all: true }, 180_000);
    assert.equal(rewrite.dryRun, true);
    assert.deepEqual(rewrite.items.map((i) => [i.beeName, i.status]).sort(), [["lost work", "unrestorable"], ["sound", "unchanged"]]);
    assert.deepEqual(rewrite.items.find((i) => i.beeId === lost.beeId)?.missing, [m3]);
    assert.deepEqual(rewrite.totals, { bundles: 2, rewrite: 0, unchanged: 1, unrestorable: 1, failed: 0, bytesBefore: rewrite.totals.bytesBefore, bytesAfter: rewrite.totals.bytesBefore });

    const verified = await client.request<CellWorkVerifyAllResult>("cell.work.verify", { all: true }, 180_000);
    assert.deepEqual({ bundles: verified.totals.bundles, ok: verified.totals.ok, failed: verified.totals.failed }, { bundles: 2, ok: 1, failed: 1 });
    assert.match(verified.items.find((i) => i.beeId === lost.beeId)?.problem ?? "", /prerequisites_missing_in_origin/);

    const revived = await revive(client, lost.beeId);
    assert.equal(revived.cell?.state, "active", "the bee is back even though its work could not be restored");
    assert.equal(g(lostSpace, ["rev-parse", "HEAD"]), m2, "provisioned at main's tip: evicted HEAD and spawn sha are both gone");
    const log = readFileSync(join(rig.dir, "hived.log"), "utf8");
    assert.match(log, /cell\.provision\.sha_fallback bee=.* target=/);
    assert.match(log, /cell\.work\.kept bee=.* status=failed/);
    assert.equal(existsSync(join(rig.workRoot, `${lostRow.id}.bundle`)), true, "the unrestorable bundle stays on disk for the operator");

    const soundRevived = await revive(client, sound.beeId);
    assert.equal(soundRevived.cell?.state, "active");
    assert.equal(g(sound.view.bee!.cwd, ["status", "--porcelain"]).includes("notes.md"), true, "the sound bundle restores as before");
  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});

async function archived(client: RpcClient, beeId: string): Promise<void> {
  await stopped(client, beeId);
  await client.request("archive", { beeId });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId })).view.lifecycle === "archived", "archived");
}

function assertThreeKindsBack(space: string, commit: string): void {
  assert.equal(g(space, ["rev-parse", "refs/heads/unpushed"]), commit, "the unpushed commit is back on its branch");
  assert.equal(g(space, ["rev-parse", "HEAD"]), commit);
  assert.equal(readFileSync(join(space, "src", "app.ts"), "utf8"), "export const version = 2;\n", "the tracked modification is back");
  assert.equal(readFileSync(join(space, "notes.md"), "utf8"), "draft\n", "the untracked file is back");
  assert.equal(g(space, ["diff", "--name-only"]), "src/app.ts");
  assert.equal(g(space, ["ls-files", "--others", "--exclude-standard"]), "notes.md");
}

const PRESSURE_ONLY = { enabled: true, archivedAfterDays: 30, stoppedAfterDays: null, trimAfterHours: null, fetchUpstream: false, minFreePercent: null, pressureIdleAfterDays: 30, budgetEnforce: true, gitQuietMinutes: 0 };

test("cell-work.7 (HON-58): under disk pressure an unpushed commit, a tracked modification and an untracked file are bundled before the checkout goes, and a message brings all three back", { timeout: 300_000 }, async () => {
  const rig = makeRig(PRESSURE_ONLY);
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(rig.dir);
    let client = await daemon.client();
    const bee = await spawnIdle(client, "pressured", rig.origin.repo);
    const space = bee.view.bee!.cwd;
    const cellId = bee.view.cell!.id;
    const { commit } = makeThreeKindsOfWork(space, rig.origin.repo);
    await archived(client, bee.beeId);
    await daemon.stop();
    daemon = null;

    daemon = await underPressure(rig, PRESSURE_ONLY);
    client = await daemon.client();
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).cell?.state === "evicted", "evicted under pressure", 120_000);
    assert.equal(existsSync(dirname(space)), false, "the checkout is gone");
    assert.equal(existsSync(join(rig.workRoot, `${cellId}.bundle`)), true, "the work is a bundle beside the bee's record");
    const row = (await client.request<ViewResult>("view", { beeId: bee.beeId })).cell!;
    assert.ok(row.workBundleAt != null && (row.workBundleBytes ?? 0) > 0, "the row names the bundle");
    assert.match(readFileSync(join(rig.dir, "hived.log"), "utf8"), /cell\.retention\.evicted cell=.* reason=disk_pressure .*work_bundle=\d+ work_commits=1 work_paths=2/);
    await daemon.stop();
    daemon = null;
    assert.deepEqual(auditPayloads(rig.dir, "cell.evicted").map((r) => r.reason), ["disk_pressure"]);

    setRetention(rig.dir, PRESSURE_ONLY);
    daemon = await startDaemon(rig.dir);
    client = await daemon.client();
    const revived = await revive(client, bee.beeId);
    assert.equal(revived.cell?.state, "active");
    assertThreeKindsBack(space, commit);
  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});

test("cell-work.8 (HON-58): the idle-days pass bundles the same three kinds of work, a commit the origin holds only as a loose object included, and a message brings them back", { timeout: 300_000 }, async () => {
  const rig = makeRig({ enabled: false, stoppedAfterDays: 0, archivedAfterDays: 0 });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(rig.dir);
    const client = await daemon.client();
    const bee = await spawnIdle(client, "idle", rig.origin.repo);
    const space = bee.view.bee!.cwd;
    const { commit } = makeThreeKindsOfWork(space, rig.origin.repo);
    await stopped(client, bee.beeId);
    const applied = await gc(client, { dryRun: false });
    const outcome = applied.outcomes!.find((o) => o.beeId === bee.beeId)!;
    assert.equal(outcome.status, "evicted");
    assert.deepEqual({ commits: outcome.workBundle?.commits, paths: outcome.workBundle?.paths }, { commits: 1, paths: 2 });
    assert.equal(existsSync(dirname(space)), false);
    const revived = await revive(client, bee.beeId);
    assert.equal(revived.cell?.state, "active");
    assertThreeKindsBack(space, commit);
  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});

test("cell-work.9 (HON-58): under disk pressure a Cell whose work cannot be bundled is skipped with the reason on its row, in the ledger and in the log, though the floor stays unmet", { timeout: 300_000 }, async () => {
  const rig = makeRig(PRESSURE_ONLY);
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(rig.dir);
    let client = await daemon.client();
    const bee = await spawnIdle(client, "unsaveable", rig.origin.repo);
    const space = bee.view.bee!.cwd;
    makeThreeKindsOfWork(space, rig.origin.repo);
    await archived(client, bee.beeId);
    await daemon.stop();
    daemon = null;
    writeFileSync(rig.workRoot, "not a directory\n");

    daemon = await underPressure(rig, PRESSURE_ONLY);
    client = await daemon.client();
    const held = await waitFor(async () => {
      const v = await client.request<ViewResult>("view", { beeId: bee.beeId });
      return v.cell?.holdReason === "work_bundle_failed" ? v : null;
    }, "held for a failed bundle", 120_000);
    await waitFor(async () => (await client.request<DeployInfoResult>("deployInfo")).cellDisk?.lastPass?.outcome === "floor_unmet", "floor unmet", 60_000);
    assert.equal(held.cell?.state, "active", "the Cell was not evicted");
    assert.equal(existsSync(join(space, "notes.md")), true, "the checkout is untouched");
    assert.equal(g(space, ["rev-parse", "HEAD"]).length, 40);
    assert.match(readFileSync(join(rig.dir, "hived.log"), "utf8"), /cell\.retention\.held cell=.* reason=work_bundle_failed/);
    await daemon.stop();
    daemon = null;
    assert.equal(auditPayloads(rig.dir, "cell.evicted").length, 0);
    const puts = auditPayloads(rig.dir, "cell.put") as Array<{ cell?: { holdReason?: string | null } }>;
    assert.ok(puts.some((p) => p.cell?.holdReason === "work_bundle_failed"), "the skip is in the ledger");
  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});

test("cell-work.10 (HON-58): hive cell evict saves the work first and a message brings the three kinds back; work that cannot be saved refuses the eviction, force or not", { timeout: 300_000 }, async () => {
  const rig = makeRig({ enabled: false, stoppedAfterDays: null, archivedAfterDays: 30 });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(rig.dir);
    const client = await daemon.client();
    const bee = await spawnIdle(client, "manual", rig.origin.repo);
    const space = bee.view.bee!.cwd;
    const { commit } = makeThreeKindsOfWork(space, rig.origin.repo);
    await stopped(client, bee.beeId);
    const evicted = await client.request<CellEvictResult>("cell.evict", { beeId: bee.beeId }, 120_000);
    assert.equal(evicted.status, "evicted", JSON.stringify(evicted));
    assert.deepEqual({ commits: evicted.workBundle?.commits, paths: evicted.workBundle?.paths }, { commits: 1, paths: 2 });
    assert.equal(existsSync(dirname(space)), false);
    assert.ok(evicted.cell?.workBundleAt != null, "the row names the bundle");
    const revived = await revive(client, bee.beeId);
    assert.equal(revived.cell?.state, "active");
    assertThreeKindsBack(space, commit);

    await stopped(client, bee.beeId);
    rmSync(rig.workRoot, { recursive: true, force: true });
    writeFileSync(rig.workRoot, "not a directory\n");
    for (const force of [false, true]) {
      const refused = await client.request<CellEvictResult>("cell.evict", { beeId: bee.beeId, force }, 120_000);
      assert.equal(refused.status, "refused", `force=${force}`);
      assert.equal(refused.reason, "work_bundle_failed");
      assert.equal(refused.cell?.state, "active");
      assert.equal(refused.cell?.holdReason, "work_bundle_failed");
    }
    assertThreeKindsBack(space, commit);
    assert.match(readFileSync(join(rig.dir, "hived.log"), "utf8"), /cell\.evict bee=.* refused reason=work_bundle_failed/);
  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});

test("cell-work.11 (HON-58): hive cell evict of a Cell whose only work is a commit the origin holds as an unreferenced object saves that commit, and a message brings it back", { timeout: 300_000 }, async () => {
  const rig = makeRig({ enabled: false, stoppedAfterDays: null, archivedAfterDays: 30 });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(rig.dir);
    const client = await daemon.client();
    const captured = await spawnIdle(client, "captured only", rig.origin.repo);
    const capturedSpace = captured.view.bee!.cwd;
    g(capturedSpace, ["checkout", "-q", "-b", "captured"]);
    writeFileSync(join(capturedSpace, "captured.ts"), "export const captured = true;\n");
    g(capturedSpace, ["add", "captured.ts"]);
    g(capturedSpace, ["commit", "-q", "-m", "captured, never landed"]);
    const capturedSha = g(capturedSpace, ["rev-parse", "HEAD"]);
    g(rig.origin.repo, ["fetch", "-q", capturedSpace, "captured"]);
    assert.equal(g(rig.origin.repo, ["cat-file", "-t", capturedSha]), "commit", "the origin holds the object");
    assert.equal(g(rig.origin.repo, ["for-each-ref", "--contains", capturedSha]), "", "no origin ref reaches it");
    await stopped(client, captured.beeId);
    const capturedEvict = await client.request<CellEvictResult>("cell.evict", { beeId: captured.beeId }, 120_000);
    assert.equal(capturedEvict.status, "evicted", JSON.stringify(capturedEvict));
    assert.equal(capturedEvict.workBundle?.commits, 1, "the commit was saved, not judged landed");
    assert.equal(existsSync(dirname(capturedSpace)), false);
    await revive(client, captured.beeId);
    assert.equal(g(capturedSpace, ["rev-parse", "refs/heads/captured"]), capturedSha);
    assert.equal(readFileSync(join(capturedSpace, "captured.ts"), "utf8"), "export const captured = true;\n");

  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});

test("cell-work.12 (HON-58 review H1): two hive cell evict calls on one Cell at once bundle it once; the other is refused op_in_flight and the saved work restores", { timeout: 300_000 }, async () => {
  const rig = makeRig({ enabled: false, stoppedAfterDays: null, archivedAfterDays: 30 });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(rig.dir);
    const client = await daemon.client();
    const bee = await spawnIdle(client, "twice", rig.origin.repo);
    const space = bee.view.bee!.cwd;
    const { commit } = makeThreeKindsOfWork(space, rig.origin.repo);
    const fd = openSync(join(space, "bulk.bin"), "w");
    for (let i = 0; i < 64; i += 1) writeSync(fd, randomBytes(1024 * 1024));
    closeSync(fd);
    await stopped(client, bee.beeId);
    const [a, b] = await Promise.all([
      client.request<CellEvictResult>("cell.evict", { beeId: bee.beeId, idempotencyKey: "first" }, 120_000),
      client.request<CellEvictResult>("cell.evict", { beeId: bee.beeId, idempotencyKey: "second" }, 120_000),
    ]);
    const statuses = [a, b].map((r) => `${r.status}:${r.reason ?? "-"}`).sort();
    assert.deepEqual(statuses, ["evicted:operator", "refused:op_in_flight"], JSON.stringify([a, b]));
    const verified = await client.request<CellWorkVerifyResult>("cell.work.verify", { beeId: bee.beeId }, 120_000);
    assert.equal(verified.status, "ok", verified.problems.join("; "));
    await revive(client, bee.beeId);
    assert.equal(statSync(join(space, "bulk.bin")).size, 64 * 1024 * 1024, "the bulk file came back too");
    rmSync(join(space, "bulk.bin"));
    assertThreeKindsBack(space, commit);
  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});

test("cell-work.13 (HON-58 review L1): a pass whose eviction is refused after its bundle was cut leaves no bundle behind", { timeout: 300_000 }, async () => {
  const rig = makeRig({ enabled: false, stoppedAfterDays: 0, archivedAfterDays: 0 });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(rig.dir);
    const client = await daemon.client();
    const bee = await spawnIdle(client, "comes back", rig.origin.repo);
    const space = bee.view.bee!.cwd;
    const cellId = bee.view.cell!.id;
    makeThreeKindsOfWork(space, rig.origin.repo);
    const fd = openSync(join(space, "bulk.bin"), "w");
    for (let i = 0; i < 512; i += 1) writeSync(fd, randomBytes(1024 * 1024));
    closeSync(fd);
    await stopped(client, bee.beeId);
    const applied = gc(client, { dryRun: false });
    await waitFor(() => existsSync(join(rig.workRoot, "tmp")), "the bundle is being cut", 60_000, 20);
    await client.request<SendRpcResult>("send", { beeId: bee.beeId, body: "wake while the pass bundles" });
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).view.runtimeState !== "stopped", "the runtime started", 60_000, 20);
    const outcome = (await applied).outcomes!.find((o) => o.beeId === bee.beeId)!;
    assert.equal(outcome.status, "refused", JSON.stringify(outcome));
    assert.equal(existsSync(join(space, "notes.md")), true);
    assert.equal(existsSync(join(rig.workRoot, `${cellId}.bundle`)), false, "no orphan bundle");
    assert.equal(existsSync(join(rig.workRoot, `${cellId}.json`)), false, "no orphan record");
    assert.equal((await client.request<ViewResult>("view", { beeId: bee.beeId })).cell?.workBundleAt, null);
  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});

test("cell-work.14 (HON-58 review H2): hive cell evict refuses a Cell holding an untracked git repository and leaves its files and commits where they are", { timeout: 300_000 }, async () => {
  const rig = makeRig({ enabled: false, stoppedAfterDays: null, archivedAfterDays: 30 });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(rig.dir);
    const client = await daemon.client();
    const bee = await spawnIdle(client, "nested", rig.origin.repo);
    const space = bee.view.bee!.cwd;
    const inner = join(space, "tools", "clone");
    mkdirSync(inner, { recursive: true });
    g(inner, ["init", "-q", "-b", "main"]);
    writeFileSync(join(inner, "inner.txt"), "only here\n");
    g(inner, ["add", "inner.txt"]);
    g(inner, ["-c", "user.name=a", "-c", "user.email=a@b", "commit", "-q", "-m", "inner work"]);
    const innerSha = g(inner, ["rev-parse", "HEAD"]);
    writeFileSync(join(space, "notes.md"), "draft\n");
    await stopped(client, bee.beeId);
    const refused = await client.request<CellEvictResult>("cell.evict", { beeId: bee.beeId }, 120_000);
    assert.equal(refused.status, "refused", JSON.stringify(refused));
    assert.equal(refused.reason, "work_unbundleable");
    assert.equal(refused.cell?.state, "active");
    assert.equal(readFileSync(join(inner, "inner.txt"), "utf8"), "only here\n");
    assert.equal(g(inner, ["rev-parse", "HEAD"]), innerSha);
  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});
