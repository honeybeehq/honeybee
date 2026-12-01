import { test } from "node:test";
import assert from "node:assert/strict";
import { harness, makeBee } from "./helpers.ts";

function crashDuringBoot(store: ReturnType<ReturnType<typeof harness>["open"]>, beeId: string): void {
  const rt = store.currentRuntime(beeId)!;
  store.updateRuntimeState(beeId, rt.generation, "stopped", { exitCause: "crashed", exitDetail: "spawn error: spawn hb-no-such-harness ENOENT" });
}

test("archive cancels the bee's queued wakes, including a backed-off boot retry", (t) => {
  const h = harness();
  t.after(() => h.cleanup());
  const store = h.open({ maxAttempts: 5 });
  const { bee } = makeBee(store);
  store.send(bee.id, "first prompt");
  crashDuringBoot(store, bee.id);
  const wake = store.enqueueWake(bee.id);
  assert.equal(wake.outcome, "enqueued");
  assert.ok(wake.command && wake.command.nextAttemptAt > wake.command.enqueuedAt, "the retry is backed off");
  store.archiveBee(bee.id);
  assert.equal(store.getCommand(wake.command.id)?.status, "done");
  assert.deepEqual(store.listCommands({ beeId: bee.id, status: "queued" }), []);
  const moot = store.auditRows().find((row) => row.kind === "command.moot" && (row.payload as { commandId?: number }).commandId === wake.command!.id);
  assert.equal((moot?.payload as { reason?: string })?.reason, "superseded_by_archive");
  store.close();
});

test("an archived bee is never given a new wake by a sweep or a boot retry; its mail stays durable", (t) => {
  const h = harness();
  t.after(() => h.cleanup());
  const store = h.open({ maxAttempts: 5 });
  const { bee } = makeBee(store);
  store.send(bee.id, "first prompt");
  crashDuringBoot(store, bee.id);
  store.archiveBee(bee.id);
  assert.equal(store.enqueueWake(bee.id).outcome, "archived");
  assert.equal(store.enqueueBootRetry(bee.id).outcome, "archived");
  assert.deepEqual(store.listCommands({ beeId: bee.id, status: "queued" }), []);
  assert.equal(store.undeliveredMessages(bee.id).length, 1);
  assert.equal(store.getBee(bee.id)?.lifecycle, "archived");
  store.close();
});

test("sending to an archived bee still unarchives it and wakes it", (t) => {
  const h = harness();
  t.after(() => h.cleanup());
  const store = h.open({ maxAttempts: 5 });
  const { bee } = makeBee(store);
  crashDuringBoot(store, bee.id);
  store.archiveBee(bee.id);
  const sent = store.send(bee.id, "come back");
  assert.equal(sent.unarchived, true);
  assert.equal(sent.wakeCommand?.verb, "send_wake");
  assert.equal(store.getBee(bee.id)?.lifecycle, "active");
  store.close();
});

test("an operator revive of an archived bee is not cancelled and still unarchives it", (t) => {
  const h = harness();
  t.after(() => h.cleanup());
  const store = h.open({ maxAttempts: 5 });
  const { bee } = makeBee(store);
  crashDuringBoot(store, bee.id);
  store.archiveBee(bee.id);
  const revive = store.enqueueCommand("revive", bee.id);
  assert.equal(store.getCommand(revive.id)?.status, "queued");
  assert.equal(store.reviveBee(bee.id).generation, 2);
  assert.equal(store.getBee(bee.id)?.lifecycle, "active");
  store.close();
});
