/**
 * v31 Cell disk retention in the REAL daemon: `cell.gc` plans over the
 * registry (age floors, dirty holds, live-runtime keeps), `--apply` parks the
 * wrapper and records `evicted` while the bee, its transcript path and cwd
 * survive; a message to the archived bee revives it and the Cell is
 * re-provisioned in place at the evicted HEAD and returns to `active`;
 * `cell.evict` handles one bee with the dirty guard; the automatic pass runs
 * on the configured interval. Temp dirs and stub agents only.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { commitOn, g, makeOrigin } from "../../driver-cell/tests/helpers.ts";
import { EVICTING_DIR } from "../../driver-cell/src/retention.ts";
import {
  DAEMON_CAPABILITIES,
  RPC_VERBS,
  type CellEvictResult,
  type CellGcResult,
  type MailboxResult,
  type SendRpcResult,
  type SpawnResult,
  type ViewResult,
} from "../src/protocol.ts";
import type { RpcClient } from "../../cli/src/client.ts";
import { makeDaemonDir, startDaemon, waitFor, type DaemonHandle } from "./helpers.ts";

const here = dirname(fileURLToPath(import.meta.url));
const CELL_AGENT_PATH = join(here, "..", "..", "driver-cell", "test-agent", "agent.mjs");

function makeRig(retention: Record<string, unknown>) {
  const root = mkdtempSync(join(tmpdir(), "hb-v2-retention-"));
  const origin = makeOrigin(root);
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
  return { dir, cellsRoot, origin, cleanup: () => { cleanup(); rmSync(root, { recursive: true, force: true }); } };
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

async function archived(client: RpcClient, beeId: string): Promise<void> {
  await client.request("archive", { beeId });
  await waitFor(async () => (await client.request<ViewResult>("view", { beeId })).view.lifecycle === "archived", "archived");
}

const gc = (client: RpcClient, params: Record<string, unknown> = {}) => client.request<CellGcResult>("cell.gc", params, 120_000);
const itemFor = (r: CellGcResult, beeId: string) => r.items.find((i) => i.beeId === beeId)!;

test("cell-retention.0: verbs and capability are published", () => {
  assert.ok(RPC_VERBS.includes("cell.gc"));
  assert.ok(RPC_VERBS.includes("cell.evict"));
  assert.ok((DAEMON_CAPABILITIES as readonly string[]).includes("cell.retention.v1"));
});

test("cell-retention.1: plan holds young and dirty Cells, keeps live ones; apply evicts a clean archived Cell; a message revives it in place", { timeout: 180_000 }, async () => {
  const rig = makeRig({ enabled: false, archivedAfterDays: 0, workBundle: false });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(rig.dir);
    const client = await daemon.client();
    const clean = await spawnIdle(client, "clean", rig.origin.repo);
    const dirty = await spawnIdle(client, "dirty", rig.origin.repo);
    const live = await spawnIdle(client, "live", rig.origin.repo);
    const cleanSpace = clean.view.bee!.cwd;
    const cleanWrapper = dirname(cleanSpace);
    writeFileSync(join(dirty.view.bee!.cwd, "wip.txt"), "uncommitted\n");
    const liveScratch = join(realpathSync(rig.dir), "tmp", live.beeId);
    assert.equal(existsSync(join(realpathSync(rig.dir), "tmp", clean.beeId)), true, "a Cell bee has a scratch dir outside its Cell");
    writeFileSync(join(liveScratch, "pgdata"), Buffer.alloc(64 * 1024));

    // Live (idle runtime) is kept; stopped-but-active is too young under the 30d default; archived-0d is planned.
    await stopped(client, clean.beeId);
    await stopped(client, dirty.beeId);
    await archived(client, clean.beeId);
    await archived(client, dirty.beeId);

    const plan = await gc(client);
    assert.equal(plan.dryRun, true);
    assert.equal(plan.outcomes, null);
    assert.equal(itemFor(plan, live.beeId).verdict, "keep");
    assert.equal(itemFor(plan, live.beeId).reason, "runtime_live");
    assert.equal(itemFor(plan, dirty.beeId).verdict, "hold");
    assert.equal(itemFor(plan, dirty.beeId).reason, "dirty_uncommitted");
    assert.equal(itemFor(plan, clean.beeId).verdict, "evict");
    assert.equal(itemFor(plan, clean.beeId).reason, "archived_age");
    assert.equal(itemFor(plan, clean.beeId).head, rig.origin.sha);
    assert.equal(itemFor(plan, clean.beeId).bytes, null, "a default pass walks no bytes");
    assert.equal(itemFor(plan, live.beeId).head, null, "a live Cell is settled from registry facts, never inspected");
    assert.equal(plan.purge, undefined, "the purge report belongs to a census");
    assert.equal(itemFor(plan, clean.beeId).scratch ?? null, null, "an archived bee's scratch went with the archive");
    assert.equal(itemFor(plan, live.beeId).scratch ?? null, null, "a default pass never inspects a live Cell, scratch included");
    const census = await gc(client, { measure: true });
    assert.equal(itemFor(census, clean.beeId).verdict, "evict");
    assert.ok((itemFor(census, clean.beeId).bytes ?? 0) > 0, "a census walks bytes");
    assert.ok(itemFor(census, live.beeId).scratch?.path, "a census names the scratch beside the Cell");
    assert.equal(realpathSync(itemFor(census, live.beeId).scratch!.path), liveScratch);
    assert.ok((itemFor(census, live.beeId).scratch?.bytes ?? 0) >= 64 * 1024, "a census measures the scratch beside the Cell");
    assert.equal(itemFor(census, live.beeId).head, rig.origin.sha, "a census inspects live Cells too");
    assert.ok(census.purge, "a census carries the purge report");
    assert.equal(plan.totals.plannedCells, 1);
    assert.equal(plan.totals.dirtyCells, 1);
    assert.equal(existsSync(cleanSpace), true, "dry run changed nothing");

    const applied = await gc(client, { dryRun: false });
    assert.ok(applied.outcomes);
    const outcome = applied.outcomes.find((o) => o.beeId === clean.beeId)!;
    assert.equal(outcome.status, "evicted");
    assert.equal(existsSync(cleanWrapper), false, "the wrapper is gone from the bee's path");
    assert.equal(existsSync(join(liveScratch, "pgdata")), true, "a live bee's scratch is never touched");
    await waitFor(() => !existsSync(join(rig.cellsRoot, EVICTING_DIR)) || readdirSync(join(rig.cellsRoot, EVICTING_DIR)).length === 0, "parked wrapper swept", 20_000);
    assert.equal(existsSync(dirty.view.bee!.cwd), true, "the dirty Cell was not touched");

    const after = await client.request<ViewResult>("view", { beeId: clean.beeId });
    assert.equal(after.bee?.lifecycle, "archived", "the bee survives eviction");
    assert.equal(after.bee?.cellId, clean.view.cell!.id, "…with its Cell id");
    assert.equal(after.bee?.cwd, cleanSpace, "…and its cwd");
    assert.equal(after.bee?.sessionLogPath, clean.view.bee!.sessionLogPath, "…and its transcript path");
    assert.equal(after.cell?.state, "evicted");
    assert.equal(after.cell?.evictedHead, rig.origin.sha);
    assert.equal(existsSync(after.bee!.sessionLogPath!), true, "the transcript file is untouched");
    const again = await gc(client);
    assert.equal(itemFor(again, clean.beeId).reason, "already_evicted");

    // Revive by message: auto-unarchive → new generation → Cell re-provisioned in place → row active again.
    commitOn(rig.origin.repo, "later.txt", "origin moved on\n", "origin advance");
    const sent = await client.request<SendRpcResult>("send", { beeId: clean.beeId, body: "hello again" });
    assert.equal(sent.unarchived, true);
    await waitFor(async () => {
      const { messages } = await client.request<MailboxResult>("mailbox", { beeId: clean.beeId });
      return messages.find((m) => m.id === sent.messageId)?.deliveredAt != null;
    }, "delivered after re-provision", 60_000);
    const revived = await client.request<ViewResult>("view", { beeId: clean.beeId });
    assert.equal(revived.view.generation, 2);
    assert.equal(revived.bee?.cwd, cleanSpace);
    assert.equal(existsSync(join(cleanSpace, ".git")), true, "re-provisioned at the same path");
    assert.equal(g(cleanSpace, ["rev-parse", "HEAD"]), rig.origin.sha, "at the evicted HEAD, not the origin's new tip");
    assert.equal(revived.cell?.state, "active");
    assert.equal(revived.cell?.evictedAt, null);
    assert.equal(revived.cell?.evictedHead, null);
    assert.match(readFileSync(join(rig.dir, "hived.log"), "utf8"), /cell\.reprovisioned bee=/);
  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});

test("cell-retention.2: cell.evict on one bee — dirty work is saved before the checkout goes, a live runtime is typed-refused, idempotent replay", { timeout: 180_000 }, async () => {
  const rig = makeRig({ enabled: false });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(rig.dir);
    const client = await daemon.client();
    const bee = await spawnIdle(client, "one", rig.origin.repo);
    const space = bee.view.bee!.cwd;
    await assert.rejects(
      client.request("cell.evict", { beeId: bee.beeId, idempotencyKey: "live" }),
      (err: Error & { code?: string }) => err.code === "runtime_refused",
    );
    await stopped(client, bee.beeId);
    writeFileSync(join(space, "wip.txt"), "uncommitted\n");
    const scratch = join(realpathSync(rig.dir), "tmp", bee.beeId);
    writeFileSync(join(scratch, "leftover"), "x");
    const evicted = await client.request<CellEvictResult>("cell.evict", { beeId: bee.beeId, idempotencyKey: "k1" });
    assert.equal(evicted.status, "evicted");
    assert.equal(evicted.forced, true, "dirty, and covered by the bundle");
    assert.equal(evicted.report?.uncommitted, true);
    assert.equal(evicted.workBundle?.paths, 1);
    assert.equal(evicted.cell?.state, "evicted");
    assert.ok(evicted.cell?.workBundleAt != null);
    assert.equal(existsSync(dirname(space)), false);
    assert.equal(existsSync(scratch), false, "cell.evict removes the scratch with the Cell");
    const replay = await client.request<CellEvictResult>("cell.evict", { beeId: bee.beeId, idempotencyKey: "k1" });
    assert.equal(replay.deduped, true);
    assert.equal(replay.status, "evicted");
    const fresh = await client.request<CellEvictResult>("cell.evict", { beeId: bee.beeId, idempotencyKey: "k3", force: true });
    assert.equal(fresh.status, "absent");
    const view = await client.request<ViewResult>("view", { beeId: bee.beeId });
    assert.equal(view.bee?.lifecycle, "active");
    assert.equal(view.view.reachable, true);
  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});

test("cell-retention.3: the automatic pass runs on its interval and evicts a clean stopped Cell past the age floor", { timeout: 180_000 }, async () => {
  const rig = makeRig({ enabled: true, stoppedAfterDays: 0, archivedAfterDays: 0, intervalHours: 200 / 3_600_000, gitQuietMinutes: 0 });
  let daemon: DaemonHandle | null = null;
  try {
    // A pass may run before slow Cell startup/stop completes. Keep periodic
    // passes short too, so a later pass observes the stopped candidate.
    daemon = await startDaemon(rig.dir, { env: { HIVE_TEST_RETENTION_INITIAL_DELAY_MS: "1500" } });
    const client = await daemon.client();
    const bee = await spawnIdle(client, "auto", rig.origin.repo);
    const space = bee.view.bee!.cwd;
    const scratch = join(realpathSync(rig.dir), "tmp", bee.beeId);
    writeFileSync(join(scratch, "pgdata"), Buffer.alloc(64 * 1024));
    await stopped(client, bee.beeId);
    assert.equal(existsSync(join(scratch, "pgdata")), true, "a stopped active bee keeps its scratch until its Cell goes");
    await waitFor(async () => (await client.request<ViewResult>("view", { beeId: bee.beeId })).cell?.state === "evicted", "auto-evicted", 60_000);
    assert.equal(existsSync(dirname(space)), false);
    assert.equal(existsSync(scratch), false, "the scratch dir dies with the evicted Cell");
    assert.match(readFileSync(join(rig.dir, "hived.log"), "utf8"), /cell\.retention\.evicted .*reason=stopped_age/);
  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});

test("cell-retention.4: a clean retained Cell (its bee moved away) is removed by the pass; the moved bee is untouched", { timeout: 180_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), "hb-v2-retention-move-"));
  const origin = makeOrigin(root);
  const cellsRoot = join(root, "cells");
  mkdirSync(cellsRoot);
  const rig = makeDaemonDir({
    cells: { root: cellsRoot, allowStubMove: true, retention: { enabled: false, retainedAfterDays: 0 } },
    agents: { stub: { command: process.execPath, adapter: "stub", args: [fileURLToPath(new URL("../../driver-cell/test-agent/agent.mjs", import.meta.url))] } },
  });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(rig.dir);
    const client = await daemon.client();
    const spawned = await client.request<SpawnResult>("spawn", { name: "mover", agent: "stub", substrate: "cell", cell: { originRepo: origin.repo } });
    const source = await waitFor(async () => {
      const v = await client.request<ViewResult>("view", { beeId: spawned.beeId });
      return v.view.runtimeState === "idle" && v.cell ? v : null;
    }, "Cell ready", 60_000);
    const { localRepoIdentity } = await import("../../driver-cell/src/git.ts");
    const repository = localRepoIdentity(origin.repo)!;
    const move = await client.request<{ id: string }>("bee.move", {
      beeId: spawned.beeId, idempotencyKey: "move",
      expected: { placementVersion: 0, cellId: source.cell!.id },
      destination: { kind: "local_checkout", cwd: origin.repo, repository, observedHead: origin.sha },
    });
    await client.request("send", { beeId: spawned.beeId, body: "continue", idempotencyKey: "first-task" });
    await waitFor(async () => (await client.request<{ phase: string }>("bee.move.get", { moveId: move.id })).phase === "complete", "move complete", 60_000);
    const retainedWrapper = dirname(source.cell!.spaceDir);
    assert.equal(existsSync(retainedWrapper), true);

    const plan = await gc(client);
    const item = plan.items.find((i) => i.cellId === source.cell!.id)!;
    assert.equal(item.cellState, "retained");
    assert.equal(item.verdict, "remove_retained");
    assert.equal(item.reason, "retained_age");
    const applied = await gc(client, { dryRun: false });
    assert.equal(applied.outcomes?.find((o) => o.cellId === source.cell!.id)?.status, "removed");
    assert.equal(existsSync(retainedWrapper), false);
    const after = await client.request<ViewResult>("view", { beeId: spawned.beeId });
    assert.equal(after.bee?.lifecycle, "active");
    assert.equal(after.bee?.cwd, origin.repo, "the moved bee keeps its checkout");
    assert.equal(after.bee?.cellId, null);
    assert.equal(after.view.reachable, true);
  } finally {
    await daemon?.stop();
    rig.cleanup();
    rmSync(root, { recursive: true, force: true });
  }
});

test("cell-retention.5: ignored env files survive eviction and come back on revive; stashes and side branches hold the Cell", { timeout: 180_000 }, async () => {
  const rig = makeRig({ enabled: false, archivedAfterDays: 0, workBundle: false });
  let daemon: DaemonHandle | null = null;
  try {
    writeFileSync(join(rig.origin.repo, ".gitignore"), ".env\n.env.*\n");
    g(rig.origin.repo, ["add", ".gitignore"]);
    g(rig.origin.repo, ["commit", "-q", "-m", "ignore env"]);
    const originSha = g(rig.origin.repo, ["rev-parse", "HEAD"]);
    daemon = await startDaemon(rig.dir);
    const client = await daemon.client();
    const env = await spawnIdle(client, "envbee", rig.origin.repo);
    const stashy = await spawnIdle(client, "stashy", rig.origin.repo);
    const branchy = await spawnIdle(client, "branchy", rig.origin.repo);
    const space = env.view.bee!.cwd;
    mkdirSync(join(space, "packages", "db"), { recursive: true });
    writeFileSync(join(space, ".env.local"), "LOCAL=1\n");
    writeFileSync(join(space, "packages", "db", ".env"), "DATABASE_URL=secret\n");
    writeFileSync(join(stashy.view.bee!.cwd, "README.md"), "# changed\n");
    g(stashy.view.bee!.cwd, ["stash", "push", "-q"]);
    g(branchy.view.bee!.cwd, ["checkout", "-q", "-b", "side"]);
    writeFileSync(join(branchy.view.bee!.cwd, "side.txt"), "side\n");
    g(branchy.view.bee!.cwd, ["add", "-A"]);
    g(branchy.view.bee!.cwd, ["-c", "user.name=t", "-c", "user.email=t@hive.invalid", "commit", "-q", "-m", "side work"]);
    g(branchy.view.bee!.cwd, ["checkout", "-q", "--detach", originSha]);
    for (const b of [env, stashy, branchy]) { await stopped(client, b.beeId); await archived(client, b.beeId); }

    const plan = await gc(client, { measure: false });
    assert.equal(itemFor(plan, env.beeId).verdict, "evict");
    assert.deepEqual(itemFor(plan, env.beeId).envFiles, [".env.local", "packages/db/.env"]);
    assert.equal(itemFor(plan, stashy.beeId).reason, "dirty_stash");
    assert.equal(itemFor(plan, branchy.beeId).reason, "dirty_unlanded");
    assert.deepEqual(itemFor(plan, branchy.beeId).report?.unlandedBranches, ["side"]);

    const applied = await gc(client, { dryRun: false, measure: false });
    const outcome = applied.outcomes!.find((o) => o.beeId === env.beeId)!;
    assert.equal(outcome.status, "evicted");
    assert.deepEqual(outcome.envFiles, [".env.local", "packages/db/.env"]);
    assert.equal(existsSync(space), false);
    const envRoot = join(dirname(rig.cellsRoot), "cell-env", env.view.cell!.spaceName);
    assert.equal(readFileSync(join(envRoot, "packages", "db", ".env"), "utf8"), "DATABASE_URL=secret\n");
    assert.equal(statSync(join(envRoot, ".env.local")).mode & 0o777, 0o600);
    assert.equal(existsSync(stashy.view.bee!.cwd), true);
    assert.equal(existsSync(branchy.view.bee!.cwd), true);

    const sent = await client.request<SendRpcResult>("send", { beeId: env.beeId, body: "back to work" });
    await waitFor(async () => {
      const { messages } = await client.request<MailboxResult>("mailbox", { beeId: env.beeId });
      return messages.find((m) => m.id === sent.messageId)?.deliveredAt != null;
    }, "delivered after re-provision", 60_000);
    assert.equal(readFileSync(join(space, ".env.local"), "utf8"), "LOCAL=1\n");
    assert.equal(readFileSync(join(space, "packages", "db", ".env"), "utf8"), "DATABASE_URL=secret\n");
    assert.equal(statSync(join(space, "packages", "db", ".env")).mode & 0o777, 0o600);
    assert.equal(existsSync(envRoot), false, "restored files leave the stash");
    assert.match(readFileSync(join(rig.dir, "hived.log"), "utf8"), /cell\.env\.restored bee=.* files=2/);
    assert.equal((await client.request<ViewResult>("view", { beeId: env.beeId })).cell?.state, "active");
  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});

test("cell-retention.6: idle Cells lose build output and keep everything else; eviction moves kept files aside and revive brings them back", { timeout: 180_000 }, async () => {
  const rig = makeRig({ enabled: false, archivedAfterDays: 0, trimAfterHours: 0, workBundle: false });
  let daemon: DaemonHandle | null = null;
  try {
    writeFileSync(join(rig.origin.repo, ".gitignore"), ".next/\n.data/\ntmp/\n");
    g(rig.origin.repo, ["add", ".gitignore"]);
    g(rig.origin.repo, ["commit", "-q", "-m", "ignores"]);
    daemon = await startDaemon(rig.dir);
    const client = await daemon.client();
    const stoppedBee = await spawnIdle(client, "stopped-dirty", rig.origin.repo);
    const live = await spawnIdle(client, "live", rig.origin.repo);
    const archivedBee = await spawnIdle(client, "archived", rig.origin.repo);
    const populate = (space: string) => {
      mkdirSync(join(space, "apps", "web", ".next"), { recursive: true });
      writeFileSync(join(space, "apps", "web", ".next", "page.js"), "built\n");
      mkdirSync(join(space, ".data"), { recursive: true });
      writeFileSync(join(space, ".data", "seed.db"), "seed\n");
    };
    for (const b of [stoppedBee, live, archivedBee]) populate(b.view.bee!.cwd);
    writeFileSync(join(stoppedBee.view.bee!.cwd, "wip.txt"), "uncommitted\n");
    await stopped(client, stoppedBee.beeId);
    await stopped(client, archivedBee.beeId);
    await archived(client, archivedBee.beeId);

    const plan = await gc(client, { measure: true });
    const stoppedItem = itemFor(plan, stoppedBee.beeId);
    assert.equal(stoppedItem.reason, "dirty_uncommitted");
    assert.equal(stoppedItem.trim.planned, true, "dirty Cells still lose build output");
    assert.deepEqual(stoppedItem.trim.entries.map((e) => e.path), ["apps/web/.next"]);
    assert.ok((stoppedItem.trim.bytes ?? 0) > 0);
    assert.deepEqual(stoppedItem.keep.entries.map((e) => e.path), [".data"]);
    assert.equal(itemFor(plan, live.beeId).trim.planned, false, "never while the runtime is live");
    assert.equal(itemFor(plan, archivedBee.beeId).verdict, "evict");
    assert.equal(itemFor(plan, archivedBee.beeId).trim.planned, false, "an evicted Cell is not trimmed first");
    assert.equal(plan.totals.trimCells, 1);
    assert.equal(plan.trimOutcomes, null);
    assert.equal(existsSync(join(stoppedBee.view.bee!.cwd, "apps", "web", ".next")), true, "dry run changed nothing");

    const applied = await gc(client, { dryRun: false });
    const trimmed = applied.trimOutcomes!.find((o) => o.beeId === stoppedBee.beeId)!;
    assert.equal(trimmed.status, "trimmed");
    assert.deepEqual(trimmed.paths, ["apps/web/.next"]);
    assert.equal(existsSync(join(stoppedBee.view.bee!.cwd, "apps", "web", ".next")), false);
    assert.equal(readFileSync(join(stoppedBee.view.bee!.cwd, "wip.txt"), "utf8"), "uncommitted\n");
    assert.equal(readFileSync(join(stoppedBee.view.bee!.cwd, ".data", "seed.db"), "utf8"), "seed\n");
    assert.equal(existsSync(join(live.view.bee!.cwd, "apps", "web", ".next", "page.js")), true);

    const evicted = applied.outcomes!.find((o) => o.beeId === archivedBee.beeId)!;
    assert.equal(evicted.status, "evicted");
    assert.deepEqual(evicted.keptPaths, [".data"]);
    const archivedSpace = archivedBee.view.bee!.cwd;
    assert.equal(existsSync(archivedSpace), false);
    const keepRoot = join(dirname(rig.cellsRoot), "cell-keep", archivedBee.view.cell!.spaceName);
    assert.equal(readFileSync(join(keepRoot, ".data", "seed.db"), "utf8"), "seed\n");
    const log = readFileSync(join(rig.dir, "hived.log"), "utf8");
    assert.match(log, /cell\.retention\.parked mode=trim cell=.* paths=1 skipped=0/);
    assert.match(log, /cell\.retention\.evicted cell=.* kept=1/);

    const sent = await client.request<SendRpcResult>("send", { beeId: archivedBee.beeId, body: "back to work" });
    await waitFor(async () => {
      const { messages } = await client.request<MailboxResult>("mailbox", { beeId: archivedBee.beeId });
      return messages.find((m) => m.id === sent.messageId)?.deliveredAt != null;
    }, "delivered after re-provision", 60_000);
    assert.equal(readFileSync(join(archivedSpace, ".data", "seed.db"), "utf8"), "seed\n");
    assert.equal(existsSync(keepRoot), false, "restored paths leave cell-keep");
    assert.match(readFileSync(join(rig.dir, "hived.log"), "utf8"), /cell\.keep\.restored bee=.* paths=1 conflicts=0/);
  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});

test("cell-retention.7: a restart inside the interval runs no boot pass and still knows the last pass's holds", { timeout: 180_000 }, async () => {
  const rig = makeRig({ enabled: true, stoppedAfterDays: 0, archivedAfterDays: 0, intervalHours: 1, workBundle: false });
  const env = { HIVE_TEST_RETENTION_INITIAL_DELAY_MS: "1500" };
  const logged = (needle: string) => readFileSync(join(rig.dir, "hived.log"), "utf8").split("\n").filter((line) => line.includes(needle));
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(rig.dir, { env });
    const client = await daemon.client();
    const bee = await spawnIdle(client, "held", rig.origin.repo);
    writeFileSync(join(bee.view.bee!.cwd, "wip.txt"), "uncommitted\n");
    await stopped(client, bee.beeId);
    await waitFor(() => logged("cell.retention.pass kind=scheduled").length === 1, "the first boot's pass", 60_000);
    assert.equal(itemFor(await gc(client, { dryRun: true }), bee.beeId).reason, "dirty_uncommitted");
    await daemon.stop();

    daemon = await startDaemon(rig.dir, { env });
    const resumed = await waitFor(() => logged("cell.retention.resumed")[0] ?? null, "the restarted daemon resumes the cadence", 30_000);
    assert.match(resumed, /judgments=1/, "the dirty hold was saved by the pass and read back at boot");
    await new Promise((done) => setTimeout(done, 6_000));
    assert.equal(logged("cell.retention.pass kind=scheduled").length, 1, "the restart bought no pass");
    assert.equal(logged("cell.retention.plan").filter((line) => line.includes("kind=scheduled")).length, 1);
  } finally {
    await daemon?.stop();
    rig.cleanup();
  }
});

const STALLED_UPLOAD_PACK = join(here, "fixtures", "stalled-upload-pack.mjs");
const GIT_ENV = { ...process.env, GIT_AUTHOR_NAME: "cell-bee", GIT_AUTHOR_EMAIL: "bee@hive.invalid", GIT_COMMITTER_NAME: "cell-bee", GIT_COMMITTER_EMAIL: "bee@hive.invalid", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };

function backdate(path: string, at: Date): void {
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) backdate(child, at);
    utimesSync(child, at, at);
  }
  utimesSync(path, at, at);
}

function startGit(cwd: string, args: string[], env: Record<string, string | undefined> = {}): { done: Promise<number | null>; stop: () => void } {
  const child = spawn("git", args, { cwd, env: { ...GIT_ENV, ...env }, stdio: "ignore", detached: true });
  const done = new Promise<number | null>((resolve) => child.once("exit", (code) => resolve(code)));
  return {
    done,
    stop: () => {
      if (child.exitCode != null || child.signalCode != null || child.pid == null) return;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {}
    },
  };
}

test("cell-retention.8 (HON-59): a Cell with a commit or a fetch in progress is not evicted by the scheduled pass or by cell.evict; once git is done the work is evicted and comes back", { timeout: 240_000 }, async () => {
  const rig = makeRig({ enabled: true, stoppedAfterDays: 0, archivedAfterDays: 0, intervalHours: 200 / 3_600_000 });
  const release = join(dirname(rig.cellsRoot), "release");
  const started: Array<ReturnType<typeof startGit>> = [];
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(rig.dir, { env: { HIVE_TEST_RETENTION_INITIAL_DELAY_MS: "1500" } });
    let client = await daemon.client();
    const committing = await spawnIdle(client, "committing", rig.origin.repo);
    const fetching = await spawnIdle(client, "fetching", rig.origin.repo);
    const commitSpace = committing.view.bee!.cwd;
    const fetchSpace = fetching.view.bee!.cwd;
    for (let i = 0; i < 150; i += 1) writeFileSync(join(rig.origin.repo, `blob-${i}.bin`), randomBytes(4096));
    g(rig.origin.repo, ["add", "-A"]);
    g(rig.origin.repo, ["commit", "-q", "-m", "a pack bigger than one pkt-line"]);
    const originTip = g(rig.origin.repo, ["rev-parse", "HEAD"]);

    writeFileSync(join(commitSpace, "feature.ts"), "export const feature = true;\n");
    g(commitSpace, ["add", "feature.ts"]);
    const hourAgo = new Date(Date.now() - 3_600_000);
    backdate(join(commitSpace, ".git"), hourAgo);
    backdate(join(fetchSpace, ".git"), hourAgo);
    const commit = startGit(commitSpace, ["commit", "-q"], { GIT_EDITOR: `sh -c 'while [ ! -f "${release}" ]; do sleep 0.1; done; echo "made while retention ran" > "$1"' --` });
    started.push(commit);
    const fetch = startGit(fetchSpace, ["fetch", "-q", "--upload-pack", `"${process.execPath}" "${STALLED_UPLOAD_PACK}" "${release}"`, rig.origin.repo, "main"]);
    started.push(fetch);
    await waitFor(() => existsSync(join(commitSpace, ".git", "COMMIT_EDITMSG")), "the commit is waiting on its editor", 30_000);
    await waitFor(() => readdirSync(join(fetchSpace, ".git", "objects", "pack")).some((n) => n.startsWith("tmp_")), "the fetch is writing its pack", 30_000);

    await stopped(client, committing.beeId);
    await stopped(client, fetching.beeId);
    const log = () => readFileSync(join(rig.dir, "hived.log"), "utf8");
    const passes = () => (log().match(/cell\.retention\.pass kind=scheduled/g) ?? []).length;
    const before = passes();
    await waitFor(() => passes() >= before + 3, "three scheduled passes over the stopped Cells", 60_000);
    for (const bee of [committing, fetching]) assert.equal((await client.request<ViewResult>("view", { beeId: bee.beeId })).cell?.state, "active", bee.view.bee!.name);
    assert.equal(existsSync(join(commitSpace, ".git", "COMMIT_EDITMSG")), true);
    assert.match(log(), new RegExp(`cell\\.retention\\.git_active cell=${committing.view.cell!.id} .*path=\\.git/`));
    assert.match(log(), new RegExp(`cell\\.retention\\.git_active cell=${fetching.view.cell!.id} .*path=\\.git/objects/pack/tmp_`));
    await daemon.stop();
    const configPath = join(rig.dir, "config.json");
    const config = JSON.parse(readFileSync(configPath, "utf8")) as { cells: { retention: Record<string, unknown> } };
    writeFileSync(configPath, JSON.stringify({ ...config, cells: { ...config.cells, retention: { ...config.cells.retention, enabled: false } } }));
    daemon = await startDaemon(rig.dir);
    client = await daemon.client();
    const refused = await client.request<CellEvictResult>("cell.evict", { beeId: fetching.beeId }, 120_000);
    assert.equal(refused.status, "refused", JSON.stringify(refused));
    assert.equal(refused.reason, "git_active");

    writeFileSync(release, "");
    assert.equal(await commit.done, 0, "the commit finished in its Cell");
    assert.equal(await fetch.done, 0, "the fetch finished in its Cell");
    assert.equal(g(commitSpace, ["log", "-1", "--format=%s"]), "made while retention ran");
    assert.equal(g(fetchSpace, ["rev-parse", "FETCH_HEAD"]), originTip);
    const madeSha = g(commitSpace, ["rev-parse", "HEAD"]);
    for (const bee of [committing, fetching]) {
      await waitFor(async () => {
        const result = await client.request<CellEvictResult>("cell.evict", { beeId: bee.beeId }, 120_000);
        if (result.status === "refused") assert.equal(result.reason, "git_active", `${bee.view.bee!.name}: ${JSON.stringify(result)}`);
        return result.status === "evicted";
      }, `${bee.view.bee!.name} evicted once git is quiet`, 60_000, 500);
    }
    assert.equal(existsSync(dirname(commitSpace)), false);
    const sent = await client.request<SendRpcResult>("send", { beeId: committing.beeId, body: "back" });
    await waitFor(async () => (await client.request<MailboxResult>("mailbox", { beeId: committing.beeId })).messages.find((m) => m.id === sent.messageId)?.deliveredAt != null, "revived", 90_000);
    assert.equal(g(commitSpace, ["rev-parse", "HEAD"]), madeSha, "the commit made during the pass came back");
  } finally {
    writeFileSync(release, "");
    for (const git of started) await Promise.race([git.done, new Promise((r) => setTimeout(r, 5_000))]);
    for (const git of started) git.stop();
    await daemon?.stop();
    rig.cleanup();
  }
});
