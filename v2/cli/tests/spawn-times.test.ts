/**
 * `hive cell spawn-times` summary: nearest-rank percentiles per phase,
 * grouped by pool hit and copy kind, with closed outcome and image counts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSince, percentile, renderSpawnTimes, summarizeSpawnTimes } from "../src/spawnTimes.ts";
import type { CellSpawnSpan, CellSpawnSpanMs } from "../../daemon/src/protocol.ts";

const NULL_MS: CellSpawnSpanMs = { spawnCall: null, cellPlan: null, queueWait: null, provision: null, poolClaim: null, gitImage: null, packCopy: null, hygiene: null, checkout: null, warm: null, restore: null, provisionOther: null, envHooks: null, agentBoot: null, firstOutput: null, ready: null, total: null };

function span(id: number, over: Partial<CellSpawnSpan>, ms: Partial<CellSpawnSpanMs>): CellSpawnSpan {
  return { id, at: id, beeId: `b${id}`, generation: 1, harness: "claude", repoKey: "0123456789abcdef", outcome: "output", poolHit: false, copyKind: "cow", copyMode: "image-cow", gitImage: "hit", fileCount: 4000, fileBucket: "1k_5k", ...over, ms: { ...NULL_MS, ...ms } };
}

test("spawn-times.cli.1: percentiles, groups and rendering", () => {
  assert.equal(percentile([], 50), null);
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50), 5);
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90), 9);
  assert.equal(percentile([7], 90), 7);
  const spans = [
    ...[100, 200, 300, 400, 500].map((t, i) => span(i + 1, {}, { total: t, provision: t / 2 })),
    span(6, { poolHit: true, gitImage: "off", outcome: "ready" }, { ready: 50 }),
    span(7, { copyKind: "cold", copyMode: "clone", gitImage: "miss", outcome: "failed" }, {}),
  ];
  const groups = summarizeSpawnTimes(spans);
  assert.deepEqual(groups.map((g) => [g.group, g.spans]), [["all", 7], ["cold-provision · cow copy", 5], ["pool · cow copy", 1], ["cold-provision · cold copy", 1]]);
  const all = groups[0]!;
  assert.deepEqual(all.outcomes, { output: 5, ready: 1, failed: 1 });
  assert.deepEqual(all.gitImage, { hit: 5, miss: 1, refresh: 0, off: 1 });
  assert.deepEqual(all.phases.total, { n: 5, p50: 300, p90: 500 });
  assert.equal(all.phases.queueWait.n, 0);
  const lines = renderSpawnTimes({ os: "linux", arch: "x64", fs: "ext4", cpus: 8, memoryGb: 32, nodeKind: "satellite" }, groups, "last 7d");
  assert.match(lines[0]!, /linux\/x64 · ext4 · 8 cpus · 32 GB · satellite/);
  assert.ok(lines.some((l) => /^ {2}total +5 +300ms +500ms$/.test(l)), lines.join("\n"));
  assert.ok(!lines.some((l) => l.includes("queueWait")), "phases with no samples are omitted");
  assert.deepEqual(renderSpawnTimes({ os: "darwin", arch: "arm64", fs: "apfs", cpus: 1, memoryGb: 1, nodeKind: "workstation" }, [], "all recorded").slice(1), ["no Cell spawns recorded yet"]);
});

test("spawn-times.cli.2: --since durations", () => {
  assert.equal(parseSince("7d"), 7 * 86_400_000);
  assert.equal(parseSince("24h"), 86_400_000);
  assert.equal(parseSince("30m"), 1_800_000);
  assert.equal(parseSince("1500"), 1500);
  assert.throws(() => parseSince("soon"), /--since takes a duration/);
});
