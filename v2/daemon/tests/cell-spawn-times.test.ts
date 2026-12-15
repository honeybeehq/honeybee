/**
 * Cell spawn-time spans end to end in the REAL daemon: a cold provision and a
 * warm-pool claim each record one span in telemetry.sqlite3 whose phases add
 * up, `cell.spawnTimes` pages them with the machine class, a prompt-less
 * spawn settles as ready, and a non-Cell bee records nothing.
 *
 * SAFETY: temp dirs only, stub agents only.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { makeOrigin } from "../../driver-cell/tests/helpers.ts";
import { RPC_VERBS, DAEMON_CAPABILITIES, type CellSpawnSpan, type CellSpawnTimesResult, type SpawnResult } from "../src/protocol.ts";
import type { RpcClient } from "../../cli/src/client.ts";
import { makeDaemonDir, startDaemon, waitFor, type DaemonHandle } from "./helpers.ts";

const here = dirname(fileURLToPath(import.meta.url));
const CELL_AGENT_PATH = join(here, "..", "..", "driver-cell", "test-agent", "agent.mjs");

function rig(cells: Record<string, unknown> = {}, opts: { cellsRootExists?: boolean } = {}): { dir: string; cellsRoot: string; origin: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), "hb-v2-spawn-times-"));
  const origin = makeOrigin(root).repo;
  const cellsRoot = join(root, "cells");
  if (opts.cellsRootExists !== false) mkdirSync(cellsRoot, { recursive: true });
  const { dir, cleanup } = makeDaemonDir({
    cells: { root: cellsRoot, ...cells },
    agents: {
      cellstub: {
        command: process.execPath,
        args: [CELL_AGENT_PATH],
        adapter: "stub",
        env: { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
      },
    },
  });
  return { dir, cellsRoot, origin, cleanup: () => { cleanup(); rmSync(root, { recursive: true, force: true }); } };
}

async function spansAfter(client: RpcClient, count: number, what: string): Promise<CellSpawnTimesResult> {
  return waitFor(async () => {
    const r = await client.request<CellSpawnTimesResult>("cell.spawnTimes", {});
    return r.spans.length >= count ? r : null;
  }, what, 60_000);
}

function assertAddsUp(span: CellSpawnSpan): void {
  const m = span.ms;
  const top = [m.spawnCall, m.queueWait, m.provision, m.envHooks, m.agentBoot];
  assert.ok(top.every((v) => v != null && v >= 0), `top-level phases present: ${JSON.stringify(m)}`);
  const sum = top.reduce<number>((a, v) => a + (v ?? 0), 0);
  assert.ok(Math.abs(sum - m.ready!) <= 3, `phases add up to ready within rounding: ${sum} vs ${m.ready}`);
  const sub = [m.poolClaim, m.gitImage, m.packCopy, m.hygiene, m.checkout, m.warm, m.restore, m.provisionOther].reduce<number>((a, v) => a + (v ?? 0), 0);
  assert.ok(Math.abs(sub - m.provision!) <= 8, `provision subphases add up: ${sub} vs ${m.provision}`);
  assert.ok(m.cellPlan! <= m.spawnCall!, "the Cell plan is inside the spawn call");
}

test("spawn-times.1: a prompted cold Cell spawn records one span that adds up; prompt-less settles ready; HSR records nothing", async () => {
  assert.ok(RPC_VERBS.includes("cell.spawnTimes"));
  assert.ok(DAEMON_CAPABILITIES.includes("cell.spawn_times.v1"));
  const r = rig();
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(r.dir);
    const client = await daemon.client();
    const empty = await client.request<CellSpawnTimesResult>("cell.spawnTimes", {});
    assert.deepEqual(empty.spans, []);
    assert.equal(empty.next, 0);
    assert.equal(empty.machine.os, "linux", "test daemons report the forced platform (startDaemon defaults to linux)");
    assert.ok(empty.machine.cpus >= 1);

    const hsr = await client.request<SpawnResult>("spawn", { name: "plain", agent: "stub", cwd: r.dir, prompt: "hi" });
    const prompted = await client.request<SpawnResult>("spawn", { name: "prompted", agent: "cellstub", substrate: "cell", cell: { originRepo: r.origin }, prompt: "hello" });
    const first = await spansAfter(client, 1, "prompted span");
    const span = first.spans[0]!;
    assert.equal(span.beeId, prompted.beeId);
    assert.equal(span.generation, 1);
    assert.equal(span.outcome, "output");
    assert.equal(span.harness, "stub");
    assert.match(span.repoKey ?? "", /^[0-9a-f]{16}$/);
    assert.equal(span.poolHit, false);
    assert.ok(span.copyMode != null && span.copyKind != null);
    assert.ok(["hit", "miss", "refresh", "off"].includes(span.gitImage));
    assert.equal(span.fileCount, 2, "the fixture tracks two files");
    assert.equal(span.fileBucket, "lt1k");
    assertAddsUp(span);
    assert.ok(span.ms.firstOutput != null && Math.abs(span.ms.total! - (span.ms.ready! + span.ms.firstOutput)) <= 2, `total = ready + first output: ${JSON.stringify(span.ms)}`);

    const quiet = await client.request<SpawnResult>("spawn", { name: "quiet", agent: "cellstub", substrate: "cell", cell: { originRepo: r.origin } });
    const both = await spansAfter(client, 2, "prompt-less span");
    const ready = both.spans.find((s) => s.beeId === quiet.beeId)!;
    assert.equal(ready.outcome, "ready");
    assert.equal(ready.ms.firstOutput, null);
    assert.equal(ready.ms.total, null);
    assert.ok(both.spans.every((s) => s.beeId !== hsr.beeId), "a non-Cell bee records no span");

    const paged = await client.request<CellSpawnTimesResult>("cell.spawnTimes", { after: first.spans[0]!.id, limit: 1 });
    assert.equal(paged.spans.length, 1);
    assert.equal(paged.spans[0]!.beeId, quiet.beeId);
    assert.equal(paged.next, paged.spans[0]!.id);
    await assert.rejects(client.request("cell.spawnTimes", { limit: 0 }), (err: Error & { code?: string }) => err.code === "invalid_request");

    const db = new DatabaseSync(join(r.dir, "telemetry.sqlite3"), { readOnly: true });
    try {
      assert.equal((db.prepare("SELECT COUNT(*) AS n FROM cell_spawns").get() as { n: number }).n, 2);
    } finally {
      db.close();
    }
  } finally {
    await daemon?.stop();
    r.cleanup();
  }
});

test("spawn-times.2: a warm-pool claim is a pool-hit span with its claim time", async () => {
  const r = rig({ warmPoolFree: 1, retention: { minFreePercent: null, minFreeBytes: null } });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(r.dir);
    const client = await daemon.client();
    await client.request<SpawnResult>("spawn", { name: "cold", agent: "cellstub", substrate: "cell", cell: { originRepo: r.origin }, prompt: "one" });
    await spansAfter(client, 1, "cold span");
    const poolRoot = join(r.cellsRoot, "_warmpool");
    await waitFor(async () => existsSync(poolRoot) && readdirSync(poolRoot).some((repo) => readdirSync(join(poolRoot, repo)).some((m) => m.startsWith("m-"))), "a pool member", 60_000);
    const warm = await client.request<SpawnResult>("spawn", { name: "warm", agent: "cellstub", substrate: "cell", cell: { originRepo: r.origin }, prompt: "two" });
    const both = await spansAfter(client, 2, "pool span");
    const cold = both.spans[0]!;
    const hit = both.spans.find((s) => s.beeId === warm.beeId)!;
    assert.equal(cold.poolHit, false);
    assert.ok(cold.ms.poolClaim != null, "the cold spawn tried the empty pool");
    assert.equal(hit.poolHit, true);
    assert.equal(hit.outcome, "output");
    assert.ok(hit.ms.poolClaim != null && hit.ms.checkout == null && hit.ms.packCopy == null);
    assert.equal(hit.gitImage, "off");
    assert.equal(hit.fileCount, 2);
    assertAddsUp(hit);
  } finally {
    await daemon?.stop();
    r.cleanup();
  }
});

test("spawn-times.3: the warm pool builds nothing while the Cells volume lacks headroom, and the next spawn is cold", async () => {
  const r = rig({ warmPoolFree: 1, retention: { minFreePercent: 100, minFreeBytes: null } });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(r.dir);
    const client = await daemon.client();
    await client.request<SpawnResult>("spawn", { name: "cold", agent: "cellstub", substrate: "cell", cell: { originRepo: r.origin }, prompt: "one" });
    await spansAfter(client, 1, "cold span");
    await waitFor(async () => /cell\.warmpool\.paused reason=disk free=\d+ total=\d+/.test(readFileSync(join(r.dir, "hived.log"), "utf8")) ? true : null, "pool paused", 30_000);
    const again = await client.request<SpawnResult>("spawn", { name: "still-cold", agent: "cellstub", substrate: "cell", cell: { originRepo: r.origin }, prompt: "two" });
    const both = await spansAfter(client, 2, "second span");
    assert.equal(both.spans.find((s) => s.beeId === again.beeId)!.poolHit, false);
    const poolRoot = join(r.cellsRoot, "_warmpool");
    assert.ok(!existsSync(poolRoot) || readdirSync(poolRoot).every((repo) => !readdirSync(join(poolRoot, repo)).some((m) => m.startsWith("m-"))), "no pool member was built");
  } finally {
    await daemon?.stop();
    r.cleanup();
  }
});

test("spawn-times.4: a machine read before the Cells root exists is not cached; the first Cell reveals its filesystem", async () => {
  const r = rig({}, { cellsRootExists: false });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(r.dir);
    const client = await daemon.client();
    const before = await client.request<CellSpawnTimesResult>("cell.spawnTimes", {});
    if (!existsSync(r.cellsRoot)) assert.equal(before.machine.fs, null);
    await client.request<SpawnResult>("spawn", { name: "first", agent: "cellstub", substrate: "cell", cell: { originRepo: r.origin }, prompt: "one" });
    const after = await spansAfter(client, 1, "first span");
    assert.ok(after.machine.fs != null, "the filesystem is known once the Cells root exists");
  } finally {
    await daemon?.stop();
    r.cleanup();
  }
});
