/**
 * Cell spawn-time span assembly (CellSpawnTimings) with deterministic clock
 * marks: phases are consecutive intervals that add up exactly, outcomes are
 * closed (output / ready / failed), replays and non-Cell runtimes record
 * nothing, and the pending map stays bounded without timers.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { CellSpawnTimings, FIRST_OUTPUT_WINDOW_MS, filesystemOf, type FinishedCellSpawn } from "../src/cellSpawnTiming.ts";
import type { ProvisionTiming } from "../../core/src/spawnTiming.ts";
import { fileBucketOf } from "../../core/src/spawnTiming.ts";

function timing(over: Partial<ProvisionTiming> = {}, ms: Partial<ProvisionTiming["ms"]> = {}): ProvisionTiming {
  return {
    poolHit: false,
    copyMode: "image-cow",
    gitImage: "hit",
    replayed: false,
    ...over,
    ms: { poolClaim: 2, gitImage: 30, packCopy: 40, hygiene: 1, checkout: 200, warm: 0, restore: null, ...ms },
  };
}

function rig(): { timings: CellSpawnTimings; out: FinishedCellSpawn[] } {
  const out: FinishedCellSpawn[] = [];
  return { timings: new CellSpawnTimings((span) => out.push(span)), out };
}

test("spawn-timing.1: a prompted cold provision yields one span whose phases add up to ready and total", () => {
  const { timings, out } = rig();
  const params = {};
  timings.called(params, 1_000);
  timings.enqueued(params, "b1", 1_120, 90, true);
  timings.started("b1", 1, 1_150);
  timings.provisioned("b1", 1, timing(), 1_450);
  timings.files("b1", 1, 3_915);
  timings.mark("b1", 1, "launched", 1_470);
  timings.mark("b1", 1, "booted", 2_100);
  assert.equal(out.length, 0, "a prompted spawn waits for its first output");
  timings.mark("b1", 1, "output", 3_600);
  assert.equal(out.length, 1);
  const span = out[0]!;
  assert.equal(span.outcome, "output");
  assert.equal(span.at, 1_000);
  assert.deepEqual(
    { call: span.ms.spawnCall, plan: span.ms.cellPlan, queue: span.ms.queueWait, provision: span.ms.provision, env: span.ms.envHooks, boot: span.ms.agentBoot, output: span.ms.firstOutput, ready: span.ms.ready, total: span.ms.total },
    { call: 120, plan: 90, queue: 30, provision: 300, env: 20, boot: 630, output: 1_500, ready: 1_100, total: 2_600 },
  );
  const m = span.ms;
  assert.equal(m.spawnCall! + m.queueWait! + m.provision! + m.envHooks! + m.agentBoot!, m.ready);
  assert.equal(m.ready! + m.firstOutput!, m.total);
  assert.equal(m.poolClaim! + m.gitImage! + m.packCopy! + m.hygiene! + m.checkout! + m.warm! + m.provisionOther!, m.provision);
  assert.equal(span.copyKind, "cow");
  assert.equal(span.gitImage, "hit");
  assert.equal(span.fileCount, 3_915);
  assert.equal(span.fileBucket, "1k_5k");
  timings.mark("b1", 1, "output", 9_000);
  assert.equal(out.length, 1, "a later output never re-records");
  assert.equal(timings.pendingCount(), 0);
});

test("spawn-timing.2: a prompt-less spawn settles as ready at boot; a pool hit carries its member's copy kind", () => {
  const { timings, out } = rig();
  const params = {};
  timings.called(params, 0);
  timings.enqueued(params, "b2", 10, 5, false);
  timings.started("b2", 1, 12);
  timings.provisioned("b2", 1, timing({ poolHit: true, copyMode: "clone", gitImage: "off" }, { gitImage: null, packCopy: null, hygiene: null, checkout: null, warm: null, poolClaim: 40 }), 60);
  timings.mark("b2", 1, "launched", 61);
  timings.mark("b2", 1, "booted", 400);
  assert.equal(out.length, 1);
  assert.equal(out[0]!.outcome, "ready");
  assert.equal(out[0]!.ms.firstOutput, null);
  assert.equal(out[0]!.ms.total, null);
  assert.equal(out[0]!.ms.ready, 400);
  assert.equal(out[0]!.poolHit, true);
  assert.equal(out[0]!.copyKind, "cold", "a pool member placed by clone is a cold copy");
  assert.equal(out[0]!.ms.provisionOther, 48 - 40);
});

test("spawn-timing.3: provisioning failure and a boot that never came are failed spans; a crash after boot is ready", () => {
  const { timings, out } = rig();
  timings.started("f1", 1, 0);
  timings.observed({ beeId: "f1", generation: 1, kind: "exited", exitCause: "crashed" });
  timings.started("f2", 1, 0);
  timings.provisioned("f2", 1, timing(), 100);
  timings.mark("f2", 1, "launched", 101);
  timings.observed({ beeId: "f2", generation: 1, kind: "exited", exitCause: "crashed" });
  timings.started("f3", 2, 0);
  timings.provisioned("f3", 2, timing(), 100);
  timings.mark("f3", 2, "launched", 101);
  timings.mark("f3", 2, "booted", 300);
  timings.observed({ beeId: "f3", generation: 2, kind: "exited", exitCause: "crashed" });
  assert.deepEqual(out.map((s) => [s.beeId, s.outcome]), [["f1", "failed"], ["f2", "failed"], ["f3", "ready"]]);
  assert.equal(out[0]!.ms.provision, null);
  assert.equal(out[0]!.ms.spawnCall, null, "a revive start has no spawn call");
  assert.equal(out[2]!.ms.ready, 300);
});

test("spawn-timing.4: a replayed provisioning and a non-Cell launch record nothing", () => {
  const { timings, out } = rig();
  timings.started("r1", 3, 0);
  timings.provisioned("r1", 3, timing({ replayed: true }), 5);
  timings.mark("r1", 3, "launched", 6);
  timings.mark("r1", 3, "booted", 50);
  timings.mark("r1", 3, "output", 60);
  timings.mark("h1", 1, "launched", 0);
  timings.mark("h1", 1, "booted", 10);
  timings.mark("h1", 1, "output", 20);
  timings.observed({ beeId: "h1", generation: 1, kind: "exited", exitCause: "clean" });
  assert.equal(out.length, 0);
  assert.equal(timings.pendingCount(), 0);
});

test("spawn-timing.5: output past the window is a mail turn, not spawn latency; stale spans settle lazily on the next start", () => {
  const { timings, out } = rig();
  timings.started("w1", 1, 0);
  timings.provisioned("w1", 1, timing(), 100);
  timings.mark("w1", 1, "launched", 100);
  timings.mark("w1", 1, "booted", 200);
  timings.mark("w1", 1, "output", 200 + FIRST_OUTPUT_WINDOW_MS + 1);
  assert.equal(out[0]!.outcome, "ready");
  timings.started("w2", 1, 0);
  timings.provisioned("w2", 1, timing(), 100);
  timings.mark("w2", 1, "launched", 100);
  timings.mark("w2", 1, "booted", 200);
  timings.started("w3", 1, 200 + FIRST_OUTPUT_WINDOW_MS + 1);
  assert.deepEqual(out.map((s) => [s.beeId, s.outcome]), [["w1", "ready"], ["w2", "ready"]]);
  assert.equal(timings.pendingCount(), 1);
});

test("spawn-timing.6: the pending map is bounded", () => {
  const { timings, out } = rig();
  for (let i = 0; i < 300; i++) timings.started(`p${i}`, 1, i);
  assert.equal(timings.pendingCount(), 256);
  assert.equal(out.length, 44);
  assert.ok(out.every((s) => s.outcome === "failed"));
});

test("spawn-timing.7: params rebuilt by normalization keep their arrival mark", () => {
  const { timings, out } = rig();
  const raw = {};
  const normalized = {};
  timings.called(raw, 100);
  timings.carry(raw, normalized, 350);
  timings.enqueued(normalized, "n1", 400, 10, false);
  timings.started("n1", 1, 410);
  timings.provisioned("n1", 1, timing(), 500);
  timings.mark("n1", 1, "launched", 500);
  timings.mark("n1", 1, "booted", 600);
  assert.equal(out[0]!.ms.spawnCall, 300);
  assert.equal(out[0]!.at, 100);
});

test("spawn-timing.7b: fenced and internal spawns without an RPC mark arrive at the shared spawn path", () => {
  const { timings, out } = rig();
  const params = {};
  timings.carry(params, params, 350);
  timings.enqueued(params, "n2", 400, 10, false);
  timings.started("n2", 1, 410);
  timings.provisioned("n2", 1, timing(), 500);
  timings.mark("n2", 1, "launched", 500);
  timings.mark("n2", 1, "booted", 600);
  assert.equal(out[0]!.ms.spawnCall, 50);
  assert.ok(out[0]!.ms.spawnCall! >= out[0]!.ms.cellPlan!);
});

test("spawn-timing.8: file buckets and filesystem names", () => {
  assert.deepEqual([null, 0, 999, 1_000, 4_999, 5_000, 19_999, 20_000, 99_999, 100_000].map(fileBucketOf), [null, "lt1k", "lt1k", "1k_5k", "1k_5k", "5k_20k", "5k_20k", "20k_100k", "20k_100k", "ge100k"]);
  assert.equal(filesystemOf("/x", "linux", () => ({ type: 0xef53 })), "ext4");
  assert.equal(filesystemOf("/x", "linux", () => ({ type: 0x9123683e })), "btrfs");
  assert.equal(filesystemOf("/x", "darwin", () => ({ type: 26 })), "apfs");
  assert.equal(filesystemOf("/x", "linux", () => ({ type: 0x1234 })), "type_1234");
  assert.equal(filesystemOf("/x", "linux", () => { throw new Error("ENOENT"); }), null);
});

test("spawn-timing.9: marks report whether a span is still open so untracked runtimes skip output checks", () => {
  const { timings } = rig();
  assert.equal(timings.mark("hsr", 1, "launched", 10), false);
  const prompted = {};
  timings.called(prompted, 0);
  timings.enqueued(prompted, "p1", 5, 1, true);
  timings.started("p1", 1, 10);
  timings.provisioned("p1", 1, timing(), 20);
  assert.equal(timings.mark("p1", 1, "launched", 30), true);
  assert.equal(timings.mark("p1", 1, "booted", 40), true);
  assert.equal(timings.mark("p1", 1, "output", 50), false);
  const quiet = {};
  timings.called(quiet, 0);
  timings.enqueued(quiet, "q1", 5, 1, false);
  timings.started("q1", 1, 10);
  timings.provisioned("q1", 1, timing(), 20);
  assert.equal(timings.mark("q1", 1, "launched", 30), true);
  assert.equal(timings.mark("q1", 1, "booted", 40), false);
});
