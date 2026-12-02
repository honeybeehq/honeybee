import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RuntimeHost } from "../src/driver.ts";
import { claudeAdapter, type EncodeContext, type HarnessAdapter } from "../../adapters/src/index.ts";

test("deliveryIssue encodes as a probe that writes nothing; deliver encodes the line it writes without the probe mark", t => {
  const dir = mkdtempSync(join(tmpdir(), "delivery-probe-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const driver = new RuntimeHost({ sessionLogDir: join(dir, "logs"), resolve: () => { throw new Error("no spawn"); } });
  const encoded: EncodeContext[] = [];
  const adapter: HarnessAdapter = {
    ...claudeAdapter,
    encodeMessage(body, ctx) {
      encoded.push(ctx);
      return claudeAdapter.encodeMessage(body, ctx);
    },
  };
  const frames: string[] = [];
  const proc = {
    beeId: "bee", pid: 1, generation: 1, phase: "running", adapter, sessionId: "thread", turnId: null,
    realEvidence: true, pendingWrites: [], turn: { messageIds: [] as number[] },
    confirmedDeliveries: new Set<number>(), pendingDeliveries: new Set<number>(),
    socket: { writable: true, destroyed: false, write: (frame: string) => frames.push(frame) },
  };
  (driver as unknown as { procs: Map<string, unknown> }).procs.set("bee", proc);

  assert.equal(driver.deliveryIssue("bee", 1, 41, "hello"), null);
  assert.deepEqual(encoded.map((ctx) => [ctx.messageId, ctx.turnActive, ctx.probe]), [[41, true, true]]);
  assert.deepEqual(frames, [], "a probe writes nothing to the runtime");
  assert.equal(driver.consumedGeneration(41), undefined);

  assert.deepEqual(driver.deliver("bee", 1, 41, "hello"), { accepted: true });
  assert.deepEqual(encoded.map((ctx) => ctx.probe), [true, undefined]);
  assert.equal(frames.length, 1);
  assert.equal(driver.consumedGeneration(41), 1);
});
