/**
 * Account removal guards (account.references.inflight.v1 and friends): one
 * reference query decides `account.remove` and the guarded lease removal; a
 * removed account's credential-backup forget is journaled with the deletion;
 * a guarded lease retirement commits before any cleanup; handoffs revalidate
 * their destination at the switch; `beeBusyReason` and the `waitForTurnEnd`
 * stop gate fence a whenIdle swap against new turns.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AccountNotFoundError,
  AccountReferencedError,
  IllegalTransitionError,
  hashBeeHandoffRequest,
  type CoreStore,
} from "../src/index.ts";
import { mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { harness } from "./helpers.ts";

const FAR = 4_102_444_800_000;

function handoffTo(store: CoreStore, beeId: string, account: string, key: string) {
  const rt = store.currentRuntime(beeId);
  const target = { agent: "codex", args: null, account };
  const request = { beeId, expected: { generation: rt?.generation ?? 0 }, target, instruction: null, stopAt: "idle" as const };
  return store.admitBeeHandoff({ ...request, idempotencyKey: key, requestHash: hashBeeHandoffRequest(request), target: { ...target, env: {} } });
}

function leased(store: CoreStore, id: string, harnessName = "codex") {
  store.createAccount({ id, harness: harnessName, homePath: `/tmp/homes/${id}`, label: id });
  return store.setAccountLease(id, { shareId: `share-${id}`, authorityNodeId: "authority", epoch: 2, expiresAt: 2_000_000_000, revokedAt: null, adoptedAt: null });
}

function refused(store: CoreStore, id: string, beeIds: string[], claimIds: string[] = []) {
  assert.throws(() => store.removeAccount(id), (error: unknown) => error instanceof AccountReferencedError
    && JSON.stringify(error.beeIds) === JSON.stringify([...beeIds].sort()) && JSON.stringify(error.claimIds) === JSON.stringify(claimIds));
  assert.ok(store.getAccount(id), "a refusal removes nothing");
}

test("account references: legacy home users block removal (what backfill would bind)", () => {
  const h = harness();
  try {
    const store = h.open();
    store.createAccount({ id: "claude-a", harness: "claude", homePath: "/tmp/homes/claude-a", label: "a" });
    const { bee } = store.createBee({ name: "legacy", agent: "claude", substrate: "hsr", cwd: "/tmp", env: { CLAUDE_CONFIG_DIR: "/tmp/homes/claude-a/" } });
    assert.equal(bee.account, null);
    assert.deepEqual(store.accountReferences("claude-a"), { beeIds: [bee.id], claimIds: [] });
    refused(store, "claude-a", [bee.id]);
    store.setBeeEnv(bee.id, {});
    assert.equal(store.removeAccount("claude-a").id, "claude-a");
  } finally { h.cleanup(); }
});

test("account references: a swapped-away live generation keeps its source referenced until it is stopped", () => {
  const h = harness();
  try {
    const store = h.open();
    store.createAccount({ id: "claude-a", harness: "claude", homePath: "/tmp/homes/claude-a", label: "a" });
    store.createAccount({ id: "claude-b", harness: "claude", homePath: "/tmp/homes/claude-b", label: "b" });
    const { bee } = store.createBee({ name: "mover", agent: "claude", substrate: "hsr", cwd: "/tmp", account: "claude-a" });
    store.updateRuntimeState(bee.id, 1, "running", { pid: 1, pidStartedAt: 1 });
    // The swap's effect: rebound, generation 1 still running on claude-a until its stop lands.
    store.setBeeAccount(bee.id, "claude-b");
    store.enqueueCommand("stop", bee.id, { cause: "stopped_by_system", reason: "swap_account:operator", thenRevive: true, retiringAccount: "claude-a" });
    assert.deepEqual(store.beesOnAccount("claude-a"), [], "no longer bound");
    refused(store, "claude-a", [bee.id]);
    store.updateRuntimeState(bee.id, 1, "stopped", { exitCause: "stopped_by_system" });
    assert.deepEqual(store.accountReferences("claude-a").beeIds, [], "the retiring generation exited");
    assert.equal(store.removeAccount("claude-a").id, "claude-a");
  } finally { h.cleanup(); }
});

test("account references: an in-flight handoff reserves its destination; the switch revalidates it", () => {
  const h = harness();
  try {
    const store = h.open();
    leased(store, "codex-dest");
    const { bee } = store.createBee({ name: "w", agent: "claude", substrate: "hsr", cwd: "/tmp/w", sessionLogPath: "/tmp/logs/w.jsonl" });
    store.updateRuntimeState(bee.id, 1, "running", { pid: 1, pidStartedAt: 1 });
    const admitted = handoffTo(store, bee.id, "codex-dest", "h-dest");
    refused(store, "codex-dest", [bee.id]);
    assert.throws(() => store.retireAccountLeaseIfUnreferenced("codex-dest"), AccountReferencedError, "guarded lease removal sees the reservation too");
    // A lease revoked by an unguarded removal is caught when the handoff binds.
    store.revokeAccountLease("codex-dest");
    store.updateRuntimeState(bee.id, 1, "idle");
    const stop = store.claimNextCommand();
    store.updateRuntimeState(bee.id, 1, "stopped", { exitCause: "stopped_by_system" });
    store.completeCommand(stop!.id);
    store.setBeeHandoffPhase(admitted.id, "summarizing");
    assert.throws(() => store.switchBeeHandoff(admitted.id, null), (error: unknown) => error instanceof IllegalTransitionError && /lease was revoked/.test(error.message));
    assert.equal(store.getBee(bee.id)?.agent, "claude", "the bee was not switched");
    assert.equal(store.getBee(bee.id)?.account, null, "nothing bound to the revoked destination");
    store.failBeeHandoff(admitted.id, { stage: "switch", code: "handoff_failed", detail: "destination revoked" });
    assert.deepEqual(store.accountReferences("codex-dest").beeIds, [], "a settled handoff releases its reservation");
  } finally { h.cleanup(); }
});

test("guarded lease retirement: live claims refuse it with their ids; otherwise it revokes and records the retired grant in one transaction", () => {
  const h = harness();
  try {
    const store = h.open();
    leased(store, "codex-lent");
    const claim = store.reserveAccountAdmission({
      id: "claim-lent", requestKey: "claim-lent-key", scope: "codex:provider-accounts", account: "codex-lent",
      operation: "spawn", units: 1, expiresAt: FAR, reconcileAfterGeneration: 0, receipt: { version: 1 },
    });
    assert.throws(() => store.retireAccountLeaseIfUnreferenced("codex-lent"), (error: unknown) => error instanceof AccountReferencedError
      && error.beeIds.length === 0 && error.claimIds[0] === claim.id);
    assert.equal(store.leaseRetirement("share-codex-lent"), null, "refused: nothing retired");
    store.releaseAccountAdmission(claim.id);
    const revoked = store.retireAccountLeaseIfUnreferenced("codex-lent");
    assert.notEqual((revoked.leasedFrom as { revokedAt: number | null }).revokedAt, null);
    assert.deepEqual(store.leaseRetirement("share-codex-lent"), { shareId: "share-codex-lent", epoch: 2, expiresAt: 2_000_000_000 });
  } finally { h.cleanup(); }
});

test("account.remove journals the credential-backup forget with the row deletion, keyed by incarnation", () => {
  const h = harness();
  try {
    const store = h.open();
    const first = store.createAccount({ id: "claude-gone", harness: "claude", homePath: "/tmp/homes/claude-gone", label: "gone" });
    const { bee } = store.createBee({ name: "w", agent: "claude", substrate: "hsr", cwd: "/tmp", account: first.id });
    assert.throws(() => store.removeAccount(first.id, { forgetCredentialBackup: true }), AccountReferencedError);
    assert.deepEqual(store.listAccountCredentialForgets(), [], "a refusal journals nothing");
    store.setBeeAccount(bee.id, null);
    store.removeAccount(first.id, { forgetCredentialBackup: true });
    assert.deepEqual(store.listAccountCredentialForgets().map(row => [row.account.id, row.account.addedAt]), [[first.id, first.addedAt]]);
    store.clearAccountCredentialForget(first.id, first.addedAt + 1);
    assert.equal(store.listAccountCredentialForgets().length, 1, "another incarnation cannot clear it");
    store.clearAccountCredentialForget(first.id, first.addedAt);
    assert.deepEqual(store.listAccountCredentialForgets(), []);
  } finally { h.cleanup(); }
});

test("whenIdle quiet: an open turn, an unsettled lifecycle command or a working runtime is busy; a turn-end stop waits for the turn", () => {
  const h = harness();
  try {
    const store = h.open();
    store.createAccount({ id: "claude-a", harness: "claude", homePath: "/tmp/homes/claude-a", label: "a" });
    const { bee } = store.createBee({ name: "w", agent: "claude", substrate: "hsr", cwd: "/tmp", account: "claude-a" });
    assert.equal(store.beeBusyReason(bee.id)?.reason, "runtime_working", "booting");
    store.updateRuntimeState(bee.id, 1, "running", { pid: 1, pidStartedAt: 1 });
    store.updateRuntimeState(bee.id, 1, "idle");
    assert.equal(store.beeBusyReason(bee.id), null);
    // Delivery opens the turn before the runtime reports it: still `idle`, but not quiet.
    const message = store.send(bee.id, "next task", { sender: "operator" }).message;
    store.markDelivered(message.id, 1, { kind: "mail", from: "operator" });
    assert.equal(store.currentRuntime(bee.id)?.state, "idle");
    assert.deepEqual(store.beeBusyReason(bee.id), { reason: "turn_open", runtimeState: "idle" });
    const stop = store.enqueueCommand("stop", bee.id, { cause: "stopped_by_system", reason: "swap_account:operator", thenRevive: true, waitForIdle: true, waitForTurnEnd: true });
    assert.equal(store.claimNextCommand(), null, "the stop never cuts the open turn");
    store.updateRuntimeState(bee.id, 1, "running");
    assert.equal(store.claimNextCommand(), null, "nor the running turn");
    store.updateRuntimeState(bee.id, 1, "idle");
    assert.equal(store.claimNextCommand()?.id, stop.id, "released at the turn end");
    assert.equal(store.beeBusyReason(bee.id)?.reason, "lifecycle_pending", "the claimed stop is still unsettled");
  } finally { h.cleanup(); }
});

test("whenIdle quiet: a dispatched stop keeps the generation busy until its exit is observed", () => {
  const h = harness();
  try {
    const store = h.open();
    const { bee } = store.createBee({ name: "w", agent: "claude", substrate: "hsr", cwd: "/tmp" });
    store.updateRuntimeState(bee.id, 1, "running", { pid: 1, pidStartedAt: 1 });
    store.updateRuntimeState(bee.id, 1, "idle");
    const stop = store.enqueueCommand("stop", bee.id, { cause: "stopped_by_system", reason: "swap_account:operator", thenRevive: true });
    assert.equal(store.claimNextCommand()?.id, stop.id);
    store.completeCommand(stop.id);
    assert.equal(store.currentRuntime(bee.id)?.state, "idle", "the exit is not observed yet");
    assert.deepEqual(store.beeBusyReason(bee.id), { reason: "stopping", runtimeState: "idle" }, "a second swap cannot slip in");
    store.updateRuntimeState(bee.id, 1, "stopped", { exitCause: "stopped_by_system" });
    assert.equal(store.beeBusyReason(bee.id), null);
  } finally { h.cleanup(); }
});

test("lease retirement floors are per share: another row of the share is fenced and retiring another share keeps the first floor", () => {
  const h = harness();
  try {
    const store = h.open();
    leased(store, "codex-one");
    store.createAccount({ id: "codex-two", harness: "codex", homePath: "/tmp/homes/codex-two", label: "two" });
    store.setAccountLease("codex-two", { shareId: "share-other", authorityNodeId: "authority", epoch: 5, expiresAt: 2_100_000_000, revokedAt: null, adoptedAt: null });
    store.retireAccountLeaseIfUnreferenced("codex-one");
    store.retireAccountLeaseIfUnreferenced("codex-two");
    assert.deepEqual(store.leaseRetirement("share-codex-one"), { shareId: "share-codex-one", epoch: 2, expiresAt: 2_000_000_000 }, "keyed by share, not by local row id");
    assert.deepEqual(store.leaseRetirement("share-other"), { shareId: "share-other", epoch: 5, expiresAt: 2_100_000_000 });
    assert.equal(store.leaseRetirement("codex-one"), null, "no floor under a row id");
  } finally { h.cleanup(); }
});

test("guarded lease retirement journals its owed cleanup in the revoking transaction", () => {
  const h = harness();
  try {
    const store = h.open();
    leased(store, "codex-clean");
    assert.equal(store.leaseCleanupPending("codex-clean"), false);
    store.retireAccountLeaseIfUnreferenced("codex-clean");
    assert.equal(store.leaseCleanupPending("codex-clean"), true);
    assert.deepEqual(store.listLeaseCleanups(), ["codex-clean"]);
    store.clearLeaseCleanup("codex-clean");
    assert.deepEqual(store.listLeaseCleanups(), []);
  } finally { h.cleanup(); }
});

test("account removal re-checks the incarnation inside the deleting transaction", () => {
  const h = harness();
  try {
    const store = h.open();
    const account = store.createAccount({ id: "claude-a", harness: "claude", homePath: "/tmp/homes/claude-a", label: "a" });
    assert.throws(() => store.removeAccount(account.id, { expectedAddedAt: account.addedAt + 1, forgetCredentialBackup: true }), AccountNotFoundError);
    assert.ok(store.getAccount(account.id), "another incarnation is never deleted");
    assert.deepEqual(store.listAccountCredentialForgets(), [], "and nothing is journaled");
    assert.equal(store.removeAccount(account.id, { expectedAddedAt: account.addedAt }).id, account.id);
  } finally { h.cleanup(); }
});

test("import creation commits with its claim: an expired claim leaves no bee", () => {
  const h = harness();
  try {
    const store = h.open();
    store.createAccount({ id: "codex-c", harness: "codex", homePath: "/tmp/homes/codex-c", label: "c" });
    const claim = { id: "claim-import", scope: "codex:provider-accounts", account: "codex-c", sourceAccount: null, operation: "spawn" as const, units: 1, expiresAt: h.now() - 1, reconcileAfterGeneration: 0, receipt: { version: 1 } };
    assert.throws(() => store.transact(() => {
      const bee = store.createBee({ id: "imported-bee", name: "imported", agent: "codex", substrate: "hsr", cwd: "/tmp", account: "codex-c" }).bee;
      store.consumeAccountAdmissionClaim(claim, bee.id);
    }), /expire/);
    assert.equal(store.getBee("imported-bee"), null, "no half-created bee");
  } finally { h.cleanup(); }
});

test("live account runtimes: a generation retiring after a swap and one launched on the account home hold it until their exit", () => {
  const h = harness();
  const home = mkdtempSync(join(tmpdir(), "hb-effective-home-"));
  try {
    const store = h.open();
    store.createAccount({ id: "claude-src", harness: "claude", homePath: home, label: "src" });
    store.createAccount({ id: "claude-dst", harness: "claude", homePath: "/tmp/homes/claude-dst", label: "dst" });
    const swapped = store.createBee({ name: "swapped", agent: "claude", substrate: "hsr", cwd: "/tmp", account: "claude-dst" }).bee;
    store.updateRuntimeState(swapped.id, 1, "running", { pid: 1, pidStartedAt: 1 });
    store.enqueueCommand("stop", swapped.id, { cause: "stopped_by_system", thenRevive: true, retiringAccount: "claude-src" });
    const link = join(mkdtempSync(join(tmpdir(), "hb-effective-link-")), "home");
    symlinkSync(home, link);
    const legacy = store.createBee({ name: "aliased", agent: "claude-fast", substrate: "hsr", cwd: "/tmp" }).bee;
    store.updateRuntimeState(legacy.id, 1, "running", { pid: 2, pidStartedAt: 2 });
    store.recordRuntimeCredentialHome(legacy.id, 1, link, "/tmp");
    assert.deepEqual(store.liveAccountRuntimes("claude-src"), [swapped.id, legacy.id].sort());
    store.updateRuntimeState(swapped.id, 1, "stopped", { exitCause: "stopped_by_system" });
    store.updateRuntimeState(legacy.id, 1, "stopped", { exitCause: "stopped_by_user" });
    assert.deepEqual(store.liveAccountRuntimes("claude-src"), [], "released once each exit is observed");
  } finally { h.cleanup(); }
});

test("launch-home records are version-stamped: an unversioned record is unknown and counts for nothing until the daemon settles it", () => {
  const h = harness();
  const home = mkdtempSync(join(tmpdir(), "hb-launch-record-"));
  try {
    const store = h.open();
    store.createAccount({ id: "claude-v", harness: "claude", homePath: home, label: "v" });
    const bee = store.createBee({ name: "old", agent: "claude", substrate: "hsr", cwd: "/tmp" }).bee;
    store.updateRuntimeState(bee.id, 1, "running", { pid: 3, pidStartedAt: 3 });
    store.recordRuntimeCredentialHome(bee.id, 1, home, "/tmp");
    assert.deepEqual(store.liveAccountRuntimes("claude-v"), [bee.id], "a current record names the home");
    assert.deepEqual(store.unknownLaunchHomes(), []);
    // What a85290fc wrote: no version stamp.
    const db = (store as unknown as { db: { prepare(sql: string): { run(...args: unknown[]): unknown } } }).db;
    db.prepare("UPDATE meta SET value = ? WHERE key = ?").run(JSON.stringify({ generation: 1, home: "/elsewhere" }), `runtime_credential_home:${bee.id}`);
    assert.deepEqual(store.liveAccountRuntimes("claude-v"), [], "an untrusted record names nothing");
    assert.deepEqual(store.unknownLaunchHomes(), [{ beeId: bee.id, generation: 1 }], "it is left for the daemon to settle");
    store.recordUnknownLaunchHome(bee.id, 1, true);
    assert.deepEqual(store.liveAccountRuntimes("claude-v"), [bee.id], "proven alive: counts for every home");
    store.recordUnknownLaunchHome(bee.id, 1, false);
    assert.deepEqual(store.liveAccountRuntimes("claude-v"), [], "not proven alive: counts for none");
    assert.deepEqual(store.unknownLaunchHomes(), []);
  } finally { h.cleanup(); }
});
