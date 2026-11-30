import assert from "node:assert/strict";
import { test } from "node:test";
import { DaemonDownError } from "../../cli/src/client.ts";
import { RpcError, type SnapshotResult, type WatchFrame } from "../../daemon/src/protocol.ts";
import { HivedLink, MISMATCH_RETRY_MS, classify, deltaVerdict, retryDelay, type HivedClient, type LinkState } from "../src/link.ts";

test("deltas apply only when they continue the applied seq", () => {
  assert.equal(deltaVerdict(10, { type: "delta", baseSeq: 10, seq: 12, events: [] }), "apply");
  assert.equal(deltaVerdict(12, { type: "delta", baseSeq: 10, seq: 12, events: [] }), "skip");
  assert.equal(deltaVerdict(10, { type: "delta", baseSeq: 11, seq: 13, events: [] }), "resync");
  assert.equal(deltaVerdict(null, { type: "delta", baseSeq: 1, seq: 2, events: [] }), "resync");
  assert.equal(deltaVerdict(10, { type: "gap", seq: 400 }), "resync");
});

test("retries back off and stay bounded", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 9].map(retryDelay), [100, 200, 400, 800, 1600, 2000, 2000]);
});

test("errors map to plain states", () => {
  assert.equal(classify(new DaemonDownError("/s", "ECONNREFUSED")).kind, "down");
  assert.equal(classify(new RpcError("daemon_starting", "x")).kind, "restarting");
  const mismatch = classify(new RpcError("protocol_mismatch", 'client speaks v2/2; server offered "v2/3"'));
  assert.deepEqual(mismatch, { kind: "mismatch", offered: "v2/3", ours: "v2/2" });
});

function snapshot(seq: number): SnapshotResult {
  return { seq, views: [], questions: [] } as unknown as SnapshotResult;
}

class FakeClient implements HivedClient {
  boot: unknown = null;
  onEvent: ((frame: WatchFrame) => void) | null = null;
  onClose: (() => void) | null = null;
  closed = false;
  requests: string[] = [];
  private readonly seq: number;
  constructor(seq: number) {
    this.seq = seq;
  }
  async request<T>(verb: string): Promise<T> {
    this.requests.push(verb);
    return snapshot(this.seq) as T;
  }
  close(): void {
    this.closed = true;
  }
}

test("a lost daemon is reconnected and re-snapshotted, keeping state transitions plain", async () => {
  const states: LinkState["kind"][] = [];
  const snapshots: number[] = [];
  const timers: Array<() => void> = [];
  const clients = [new FakeClient(5), new FakeClient(9)];
  let attempts = 0;
  const link = new HivedLink(
    { socketPath: "/lab/hived.sock", dataDir: "/lab" },
    { snapshot: (s) => snapshots.push(s.seq), events: () => undefined, state: (s) => states.push(s.kind) },
    async () => {
      attempts += 1;
      if (attempts === 2) throw new DaemonDownError("/lab/hived.sock", "ECONNREFUSED");
      return clients.shift()!;
    },
    (fn) => {
      timers.push(fn);
      return setTimeout(() => undefined, 0);
    },
  );
  link.start();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(snapshots, [5]);
  assert.equal(link.live, true);
  const first = (link as unknown as { client: FakeClient }).client;
  first.onClose?.();
  assert.equal(link.live, false);
  timers.shift()!();
  await new Promise((r) => setImmediate(r));
  timers.shift()!();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(snapshots, [5, 9]);
  assert.deepEqual(states, ["live", "restarting", "down", "live"]);
  link.stop();
});

test("a gap re-snapshots on the same connection", async () => {
  const client = new FakeClient(3);
  const snapshots: number[] = [];
  const link = new HivedLink({ socketPath: "/s", dataDir: "/d" }, { snapshot: (s) => snapshots.push(s.seq), events: () => undefined, state: () => undefined }, async () => client);
  link.start();
  await new Promise((r) => setImmediate(r));
  client.onEvent?.({ type: "gap", seq: 50 });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(client.requests, ["watch", "snapshot"]);
  assert.equal(snapshots.length, 2);
  link.stop();
});

test("a protocol mismatch keeps retrying slowly, so a reverted daemon is picked up again", async () => {
  const states: LinkState[] = [];
  const delays: number[] = [];
  const link = new HivedLink({ socketPath: "/s", dataDir: "/d" }, { snapshot: () => undefined, events: () => undefined, state: (s) => states.push(s) }, async () => {
    throw new RpcError("protocol_mismatch", 'client speaks v2/2; server offered "v2/3"');
  }, (_fn, ms) => {
    delays.push(ms);
    return setTimeout(() => undefined, 0);
  });
  link.start();
  await new Promise((r) => setImmediate(r));
  assert.equal(states.at(-1)?.kind, "mismatch");
  assert.deepEqual(delays, [MISMATCH_RETRY_MS]);
  link.stop();
});
