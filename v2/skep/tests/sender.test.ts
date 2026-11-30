import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { RpcError } from "../../daemon/src/protocol.ts";
import { hivedCall, kernelAction, keyed } from "../src/acts.ts";
import { outcomeOf, readEndpoint } from "../src/kernel.ts";
import { LinkUnavailableError } from "../src/link.ts";
import { Sender, type KernelExecution } from "../src/sender.ts";

class FakeHived {
  live = true;
  calls: Array<{ verb: string; params: Record<string, unknown> }> = [];
  seen = new Set<string>();
  async request<T>(verb: string, params: Record<string, unknown> = {}): Promise<T> {
    this.calls.push({ verb, params });
    const key = String(params.idempotencyKey);
    const deduped = this.seen.has(key);
    this.seen.add(key);
    return { messageId: 41, deduped } as T;
  }
}

function fakeKernel(answering: boolean, answer: Awaited<ReturnType<KernelExecution["execute"]>>): KernelExecution & { calls: string[] } {
  const calls: string[] = [];
  return { answering, calls, async execute(key, type) { calls.push(`${type}:${key}`); return answer; } };
}

test("one act carries one key into either lane", () => {
  const act = keyed({ kind: "send", beeId: "b", body: "hi", urgency: "idle" });
  assert.equal(hivedCall(act).params.idempotencyKey, act.key);
  assert.deepEqual(hivedCall(act), { verb: "send", params: { beeId: "b", body: "hi", urgency: "idle", senderKind: "human", idempotencyKey: act.key } });
  assert.deepEqual(kernelAction(act.act), { type: "mail.send", payload: { beeId: "b", body: "hi", urgency: "idle" } });
  assert.deepEqual(kernelAction({ kind: "interrupt", beeId: "b" }), { type: "bees.interrupt", payload: { beeId: "b" } });
  assert.deepEqual(kernelAction({ kind: "answer", beeId: "b", questionId: "q", answer: "yes" }), { type: "questions.answer", payload: { questionId: "q", answer: "yes" } });
});

test("while the kernel answers every act goes through it, never around it", async () => {
  const hived = new FakeHived();
  const kernel = fakeKernel(true, { ok: true, result: { messageId: 7 } });
  const act = keyed({ kind: "send", beeId: "b", body: "hi", urgency: "next" });
  const outcome = await new Sender(hived, kernel).run(act);
  assert.equal(outcome.lane, "apiary");
  assert.deepEqual(kernel.calls, [`mail.send:${act.key}`]);
  assert.equal(hived.calls.length, 0);
});

test("with no kernel the act goes straight to hived", async () => {
  const hived = new FakeHived();
  const outcome = await new Sender(hived, fakeKernel(false, { ok: true, result: null })).run(keyed({ kind: "stop", beeId: "b" }));
  assert.equal(outcome.lane, "honeybee");
  assert.equal(hived.calls[0]?.verb, "stop");
});

test("a kernel lost mid-send is finished on hived with the same key, so Honeybee lands it once", async () => {
  const hived = new FakeHived();
  const act = keyed({ kind: "send", beeId: "b", body: "hi", urgency: "next" });
  hived.seen.add(act.key);
  const outcome = await new Sender(hived, fakeKernel(true, { lost: "Apiary stopped answering" })).run(act);
  assert.equal(hived.calls[0]?.params.idempotencyKey, act.key);
  assert.ok(outcome.status === "done");
  assert.equal(outcome.deduped, true);
  assert.equal(outcome.resumed, "Apiary stopped answering");
});

test("an unconfirmed kernel outcome is not resent around the kernel", async () => {
  const hived = new FakeHived();
  const outcome = await new Sender(hived, fakeKernel(true, { unconfirmed: "not_confirmed" })).run(keyed({ kind: "send", beeId: "b", body: "x", urgency: "next" }));
  assert.equal(outcome.status, "unconfirmed");
  assert.equal(hived.calls.length, 0);
});

test("a send whose fate is unknown is not confirmed, and one that never left is unsent", async () => {
  const closed = { live: true, async request(): Promise<never> { throw new Error("the connection closed"); } };
  assert.equal((await new Sender(closed, null).run(keyed({ kind: "send", beeId: "b", body: "x", urgency: "next" }))).status, "unconfirmed");
  const down = { live: false, async request(): Promise<never> { throw new LinkUnavailableError({ kind: "down", reason: "ECONNREFUSED" }); } };
  assert.equal((await new Sender(down, null).run(keyed({ kind: "send", beeId: "b", body: "x", urgency: "next" }))).status, "unsent");
  const starting = { live: true, async request(): Promise<never> { throw new RpcError("daemon_starting", "starting"); } };
  assert.equal((await new Sender(starting, null).run(keyed({ kind: "send", beeId: "b", body: "x", urgency: "next" }))).status, "unsent");
});

test("a hived refusal is reported with its code", async () => {
  const hived = { live: true, async request(): Promise<never> { throw new RpcError("bee_not_found", "no such bee"); } };
  const outcome = await new Sender(hived, null).run(keyed({ kind: "archive", beeId: "b" }));
  assert.deepEqual(outcome, { status: "refused", lane: "honeybee", code: "bee_not_found", message: "no such bee" });
});

test("W1 outcomes parse to done, refused, held or unconfirmed", () => {
  assert.deepEqual(outcomeOf({ type: "outcome", key: "k", phase: "executed", ok: true, result: 1 }), { ok: true, result: 1 });
  assert.deepEqual(outcomeOf({ type: "outcome", key: "k", phase: "executed", ok: false, code: "caller_refused", error: "no" }), { ok: false, code: "caller_refused", error: "no" });
  assert.deepEqual(outcomeOf({ type: "outcome", key: "k", phase: "held", reason: "home_unreachable" }), { unconfirmed: "held by Apiary (home_unreachable)" });
  assert.deepEqual(outcomeOf({ type: "outcome", key: "k", phase: "executed", ok: true, result: 1, unconfirmed: "not_confirmed" }), { unconfirmed: "not_confirmed" });
  assert.equal(outcomeOf({ type: "patch" }), null);
});

test("an endpoint whose kernel is gone does not count", () => {
  const home = mkdtempSync(join(tmpdir(), "skep-kernel-"));
  writeFileSync(join(home, "kernel.endpoint.json"), JSON.stringify({ port: 1, token: "t", pid: 4242 }));
  assert.equal(readEndpoint(home, () => false), null);
  assert.deepEqual(readEndpoint(home, () => true), { port: 1, token: "t", pid: 4242 });
  assert.equal(readEndpoint(join(home, "missing")), null);
  writeFileSync(join(home, "kernel.endpoint.json"), JSON.stringify({ port: 70000, token: "t", pid: 4242 }));
  assert.equal(readEndpoint(home, () => true), null);
});

test("a kernel lost mid-send whose fallback could not reach hived stays not confirmed, keeping its key", async () => {
  const down = { live: false, async request(): Promise<never> { throw new LinkUnavailableError({ kind: "down", reason: "ECONNREFUSED" }); } };
  const outcome = await new Sender(down, fakeKernel(true, { lost: "Apiary stopped answering before it confirmed" })).run(keyed({ kind: "send", beeId: "b", body: "x", urgency: "next" }));
  assert.equal(outcome.status, "unconfirmed");
});

test("an ambiguous kernel failure is not confirmed, never refused", () => {
  assert.deepEqual(outcomeOf({ type: "outcome", key: "k", phase: "executed", ok: false, code: "unknown", error: "the link dropped mid-send", ambiguous: true }), { unconfirmed: "the link dropped mid-send" });
});

test("invalid_request on a send is not confirmed, since Honeybee reports an unexpected failure the same way", async () => {
  const odd = { live: true, async request(): Promise<never> { throw new RpcError("invalid_request", "boom"); } };
  assert.equal((await new Sender(odd, null).run(keyed({ kind: "send", beeId: "b", body: "x", urgency: "next" }))).status, "unconfirmed");
  assert.equal((await new Sender(odd, null).run(keyed({ kind: "stop", beeId: "b" }))).status, "refused");
});
