import "../../core/tests/hostBeeEnv.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { assertConfinedSpawn, assertConfinedVerb, CELL_NAMESPACE_PENDING_GRACE_MS, CELL_NAMESPACE_REPROBE_MS, CELL_NAMESPACE_RETAINED_MAX, CellNamespaceWatch, classifyPeer, peerConfinement, peerUserNamespace, runnerHostUserNamespace, runtimeUserNamespace, strictConfinementReasons, type PeerClass, type ProcReader } from "../src/confinedPeer.ts";
import { RpcError } from "../src/protocol.ts";

const peer = {uid: 1000, pid: 42, processBirth: "linux:99"};
const reader = (changes: Partial<ProcReader> = {}): ProcReader => ({open: () => 7, birth: () => "linux:99", userns: () => "user:[1]", selfUserns: () => "user:[1]", close: () => {}, ...changes});
const classify = (options: {platform?: string; proc?: ProcReader; substrate?: () => string | null} = {}): PeerClass => classifyPeer(peer, {platform: options.platform, proc: options.proc ?? reader(), owner: () => { const substrate = options.substrate?.() ?? null; return substrate === null ? null : {beeId: "bee", generation: 1, substrate}; }});
const onLinux = (options: {proc?: ProcReader; substrate?: () => string | null; strict?: boolean; registered?: boolean}) => peerConfinement(() => classify({platform: "linux", proc: options.proc, substrate: options.substrate}), {platform: "linux", strict: options.strict, registered: options.registered});
const refused = (error: unknown) => error instanceof RpcError && error.code === "confined_spawn_refused";

test("confinement uses pinned process birth and namespace, failing closed", () => {
  assert.equal(onLinux({proc: reader()}), "unconfined");
  assert.equal(onLinux({proc: reader({userns: () => "user:[2]"})}), "confined");
  assert.equal(onLinux({proc: reader(), substrate: () => "cell"}), "confined");
  assert.equal(onLinux({proc: reader({open: () => {throw new Error("gone");}})}), "confined");
  assert.equal(onLinux({proc: reader({birth: () => "linux:100"})}), "confined");
  let closed = false;
  assert.equal(peerUserNamespace(peer, reader({birth: () => {throw new Error("exited after open");}, close: fd => {assert.equal(fd, 7); closed = true;}})), "unavailable");
  assert.equal(closed, true);
  let reads = 0;
  assert.equal(onLinux({proc: reader({birth: () => ++reads === 1 ? "linux:99" : "linux:100"})}), "confined");
  assert.equal(classifyPeer(peer, {platform: "darwin", proc: reader({open: () => {throw new Error("must not read proc");}}), owner: () => null}).namespace, "unread");
  assert.equal(peerConfinement(() => {throw new Error("must not classify");}, {platform: "darwin"}), "unknown");
});

test("strict mode triggers and trusted host exceptions", () => {
  assert.deepEqual(strictConfinementReasons(false, "different"), []);
  assert.deepEqual(strictConfinementReasons(false), []);
  assert.deepEqual(strictConfinementReasons(true), ["setuid_bwrap"]);
  assert.deepEqual(strictConfinementReasons(false, "same"), ["cell_userns_unisolated"]);
  assert.deepEqual(strictConfinementReasons(false, "unavailable"), ["cell_userns_unisolated"]);
  assert.equal(onLinux({proc: reader(), strict: true}), "confined");
  for (const options of [{registered: true}, {substrate: () => "hsr"}]) {
    assert.equal(onLinux({proc: reader(), strict: true, ...options}), "unconfined");
  }
});

const forbidden = [{}, {substrate: "hsr"}, {substrate: "cell", cell: {sandbox: false}}, {substrate: "cell", cwd: "/tmp"}, {substrate: "cell", node: "other"}, {substrate: "cell", nodeId: "other"}, {substrate: "cell", relay: "other"}];
test("confined spawn refuses every forbidden placement and permits sandboxed Cells and inbox", () => {
  for (const params of forbidden) assert.throws(() => assertConfinedSpawn(params, {confinement: "confined"}), refused);
  assert.throws(() => assertConfinedSpawn({substrate: "cell"}, {confinement: "confined", ingress: "node_relay"}), refused);
  for (const params of [{substrate: "cell"}, {substrate: "cell", cell: {sandbox: true}}, {agent: "inbox"}]) assert.doesNotThrow(() => assertConfinedSpawn(params, {confinement: "confined"}));
});

test("no false positives: host CLI, registered Apiary service, and host HSR bee", () => {
  for (const attribution of [undefined, "hsr"]) {
    const confinement = onLinux({proc: reader(), substrate: () => attribution ?? null});
    assert.equal(confinement, "unconfined");
    for (const params of forbidden) assert.doesNotThrow(() => assertConfinedSpawn(params, {confinement}));
  }
  for (const params of forbidden) {
    assert.doesNotThrow(() => assertConfinedSpawn(params, {confinement: "confined", spawnServiceAuthority: true}));
    assert.doesNotThrow(() => assertConfinedSpawn(params, {confinement: "unknown"}));
  }
});

test("confined credential and service registration verbs are refused", () => {
  for (const verb of ["account.lease.export", "account.credentials.export", "account.credentials.status", "account.credentials.refresh", "rpc.localTrust.challenge", "rpc.localTrust.register", "cell.spawnTimes"]) {
    assert.throws(() => assertConfinedVerb(verb, "confined"), error => error instanceof RpcError && error.code === "confined_peer_refused");
    for (const state of ["unconfined", "unknown"] as const) assert.doesNotThrow(() => assertConfinedVerb(verb, state));
  }
});

test("runtime namespace follows the sandbox child rather than its host wrapper", async () => {
  const {runtimeUserNamespace} = await import("../src/confinedPeer.ts");
  for (const isolated of [true, false]) {
    const proc = reader({open: pid => pid, children: fd => fd === 1 ? [2] : [], userns: fd => fd === 2 && isolated ? "user:[2]" : "user:[1]"});
    assert.equal(runtimeUserNamespace(1, proc), isolated ? "different" : "same");
  }
});

test("confined allowlist denies every other verb including transcript and all placement indirections", async () => {
  const {ConfinedAdmission} = await import("../src/confinedPeer.ts");
  const {RPC_VERBS} = await import("../src/protocol.ts");
  const admission = new ConfinedAdmission();
  const identity = {beeId: "self", generation: 1, parentId: "parent", canSend: (id: string) => id === "parent"};
  const allowed = new Set(["view", "list", "send", "question.ask", "seal.create"]);
  for (const verb of [...RPC_VERBS, "bee.transcript", "future.verb"]) {
    if (allowed.has(verb)) continue;
    assert.throws(() => admission.admit(verb, {}, identity), error => error instanceof RpcError && error.code === "confined_peer_refused", verb);
  }
  for (const verb of ["view", "question.ask", "seal.create"]) {
    assert.equal(admission.admit(verb, {}, identity).beeId, "self");
    assert.throws(() => admission.admit(verb, {beeId: "other"}, identity));
  }
  assert.deepEqual(admission.admit("list", {}, identity), {});
  assert.throws(() => admission.admit("list", {beeId: "other"}, identity));
  assert.throws(() => admission.admit("send", {beeId: "other", body: "x"}, identity));
  assert.throws(() => admission.admit("send", {beeId: "parent", sender: "operator", body: "x"}, identity));
  assert.throws(() => admission.admit("send", {beeId: "parent", body: "x"}, {...identity, canSend: () => false}));
  assert.throws(() => admission.admit("send", {beeId: "parent", body: "x", node: "remote"}, identity));
  const sent = admission.admit("send", {beeId: "parent", body: "x", urgency: "now", idempotencyKey: "key"}, identity);
  assert.equal(sent.sender, "self");
  assert.equal(sent.urgency, "next");
  assert.notEqual(sent.idempotencyKey, "key");
  assert.equal(sent.idempotencyKey, admission.admit("send", {beeId: "parent", body: "x", idempotencyKey: "key"}, {...identity, generation: 2}).idempotencyKey);
});

test("confined writes enforce UTF-8 size and per-bee rate bounds across generations", async () => {
  const {ConfinedAdmission} = await import("../src/confinedPeer.ts");
  const identity = {beeId: "self", generation: 1, parentId: "parent", canSend: () => true};
  for (const [verb, limit, params] of [["send", 60, {beeId: "parent", body: "x"}], ["question.ask", 12, {text: "x"}], ["seal.create", 12, {title: "x"}]] as const) {
    const policy = new ConfinedAdmission();
    for (let i = 0; i < limit; i++) policy.admit(verb, params, {...identity, generation: i + 1}, 1000);
    assert.throws(() => policy.admit(verb, params, identity, 2000));
    assert.doesNotThrow(() => policy.admit(verb, params, identity, 61000));
  }
  const policy = new ConfinedAdmission();
  for (const [verb, params] of [["send", {beeId: "parent", body: "x".repeat(65537)}], ["question.ask", {text: "ø".repeat(4097)}], ["seal.create", {title: "x".repeat(513)}], ["question.ask", {text: "x", options: Array(33).fill("x")}], ["seal.create", {title: "x", refs: ["x".repeat(1025)]}], ["question.ask", {text: "x", id: "x".repeat(129)}]] as const) assert.throws(() => policy.admit(verb, params, identity));
});

test("bwrap mode detects the setuid bit on the resolved executable", async () => {
  const {bwrapMode} = await import("../src/confinedPeer.ts");
  const {mkdtempSync, writeFileSync, chmodSync, realpathSync} = await import("node:fs");
  const {tmpdir} = await import("node:os");
  const {join} = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "hb-bwrap-mode-"));
  const file = join(dir, "bwrap");
  writeFileSync(file, "fixture");
  chmodSync(file, 0o755);
  assert.deepEqual(bwrapMode(dir), {path: realpathSync(file), setuid: false});
  chmodSync(file, 0o4755);
  assert.deepEqual(bwrapMode(dir), {path: realpathSync(file), setuid: true});
});

test("Linux confinement follows the kernel rather than a simulated process platform", {skip: process.platform !== "linux"}, () => {
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", {value: "darwin"});
  try {
    assert.equal(peerConfinement(() => classify({proc: reader()})), "unconfined");
    assert.equal(peerConfinement(() => classify({proc: reader({userns: () => "user:[2]"})})), "confined");
  } finally { Object.defineProperty(process, "platform", platform); }
});

test("a confined caller whose ancestry is denied before its bee runtime is refused as ownerless", async () => {
  const {HiveDaemon} = await import("../src/daemon.ts");
  const {ConfinedAdmission} = await import("../src/confinedPeer.ts");
  const bootId = "11111111-1111-1111-1111-111111111111";
  const present = (pid: number, ppid: number) => ({kind: "present", pid, ppid, uid: 1000, pgid: pid, state: "live", birth: `linux:${pid}`, bootId, startedAtMs: 1, waitStatus: null}) as const;
  const bee = {id: "cell-bee", lifecycle: "active", parentId: "parent", parentExternal: false, agent: "stub", substrate: "cell"};
  const runtime = {beeId: bee.id, generation: 1, state: "running", pid: 2};
  const store = {
    runtimesByPid: (pid: number) => pid === runtime.pid ? [{beeId: bee.id, generation: runtime.generation, substrate: bee.substrate, stopped: false}] : [],
    getBee: (id: string) => id === bee.id ? bee : null, currentRuntime: () => runtime,
    runtimeProcessIdentity: () => ({kind: "bound", identity: {pid: 2, birth: "linux:2", bootId}}),
  };
  const localPeer = {uid: 1000, pid: 4, processBirth: "linux:4"};
  const admit = (denied: boolean) => {
    const owner = Object.create(HiveDaemon.prototype) as Record<string, unknown>;
    Object.assign(owner, {store, stopping: false, confinedAdmission: new ConfinedAdmission(), lineageInspect: (pid: number) => pid === 4 ? present(4, 3) : pid === 3 ? (denied ? {kind: "unavailable", reason: "permission_denied"} : present(3, 2)) : pid === 2 ? present(2, 1) : present(1, 0)});
    const conn = {localPeer, ingress: "local_unix", confinement: "confined", peerClass: () => classifyPeer(localPeer, {platform: "linux", proc: reader(), owner: () => (owner.peerOwner as (peer: typeof localPeer) => unknown).call(owner, localPeer) as never})};
    return (owner.admitConfined as (verb: string, params: Record<string, unknown>, conn: unknown) => Record<string, unknown>).call(owner, "view", {}, conn);
  };
  assert.deepEqual(admit(false), {beeId: bee.id});
  assert.throws(() => admit(true), error => error instanceof RpcError && error.code === "confined_peer_refused" && /no live owning bee/.test(error.message));
});

const BWRAP_EXE = "/usr/bin/bwrap", NODE_EXE = "/usr/bin/node", HOST_CMDLINE = "node\0runner-host.js\0";
interface FakeProc { userns: string; exe: string; cmdline?: string; children: number[] }
const isSandboxWrapper = (exe: string) => exe === BWRAP_EXE;
const fakeTree = (tree: Map<number, FakeProc>): ProcReader => ({
  open: pid => { if (!tree.has(pid)) throw new Error("gone"); return pid; },
  birth: fd => `linux:${fd}`,
  userns: fd => tree.get(fd)!.userns,
  selfUserns: () => "user:[4026531837]",
  children: fd => tree.get(fd)!.children,
  exe: fd => tree.get(fd)!.exe,
  cmdline: fd => tree.get(fd)!.cmdline ?? tree.get(fd)!.exe,
  close: () => {},
});
const HOST = 977157, BWRAP = 977164, CLAUDE = 977166;
type Stage = "host" | "forked" | "bwrap" | "sandboxed" | "exited" | "unwrapped" | "spoofed";
const hostTree = (stage: Stage): Map<number, FakeProc> => {
  const host = "user:[4026531837]";
  const tree = new Map<number, FakeProc>([[HOST, {userns: host, exe: NODE_EXE, cmdline: HOST_CMDLINE, children: stage === "host" ? [] : [BWRAP]}]]);
  if (stage === "forked") tree.set(BWRAP, {userns: host, exe: NODE_EXE, cmdline: HOST_CMDLINE, children: []});
  else if (stage === "unwrapped") tree.set(BWRAP, {userns: host, exe: "/usr/local/bin/claude", children: []});
  else if (stage === "spoofed") tree.set(BWRAP, {userns: host, exe: "/home/user/.local/bin/claude", cmdline: "bwrap\0", children: []});
  else if (stage !== "host") tree.set(BWRAP, {userns: host, exe: BWRAP_EXE, children: stage === "sandboxed" ? [CLAUDE] : []});
  if (stage === "sandboxed") tree.set(CLAUDE, {userns: "user:[4026532569]", exe: "/usr/local/bin/claude", children: []});
  return tree;
};
const walk = (stage: Stage, from: "host" | "bwrap", proc = fakeTree(hostTree(stage))) => from === "host" ? runnerHostUserNamespace(HOST, proc, {isSandboxWrapper}) : runtimeUserNamespace(BWRAP, proc, {isSandboxWrapper});

test("runtime namespace walks the exact runner-host, bwrap, sandboxed child tree at every startup stage", () => {
  assert.equal(walk("host", "host"), "pending");
  assert.equal(walk("forked", "host"), "pending");
  for (const stage of ["bwrap", "exited"] as const) {
    assert.equal(walk(stage, "bwrap"), "pending");
    assert.equal(walk(stage, "host"), "pending");
  }
  assert.equal(walk("sandboxed", "bwrap"), "different");
  assert.equal(walk("sandboxed", "host"), "different");
  for (const stage of ["unwrapped", "spoofed"] as const) {
    assert.equal(walk(stage, "bwrap"), "same");
    assert.equal(walk(stage, "host"), "same");
  }
  assert.equal(walk("forked", "bwrap"), "same");
  assert.equal(runtimeUserNamespace(BWRAP, fakeTree(hostTree("bwrap"))), "same");
  assert.equal(walk("bwrap", "bwrap", {...fakeTree(hostTree("bwrap")), exe: () => { throw new Error("EACCES"); }}), "same");
  assert.equal(walk("sandboxed", "bwrap", {...fakeTree(hostTree("sandboxed")), exe: () => { throw new Error("EACCES"); }}), "different");
  assert.equal(walk("sandboxed", "host", {...fakeTree(hostTree("sandboxed")), userns: () => "user:[2]"}), "unavailable");

  const helper = hostTree("sandboxed");
  helper.get(HOST)!.children.push(500);
  helper.set(500, {userns: "user:[4026531837]", exe: "/bin/sh", children: []});
  assert.equal(walk("sandboxed", "host", fakeTree(helper)), "same");
  const twoSandboxes = hostTree("sandboxed");
  twoSandboxes.get(HOST)!.children.push(600);
  twoSandboxes.set(600, {userns: "user:[4026531837]", exe: BWRAP_EXE, children: []});
  assert.equal(walk("sandboxed", "host", fakeTree(twoSandboxes)), "pending");
  twoSandboxes.get(600)!.children.push(601);
  twoSandboxes.set(601, {userns: "user:[4026532600]", exe: "/usr/local/bin/claude", children: []});
  assert.equal(walk("sandboxed", "host", fakeTree(twoSandboxes)), "different");
  const stalledChild = hostTree("unwrapped");
  stalledChild.get(BWRAP)!.children.push(700);
  stalledChild.set(700, {userns: "user:[4026531837]", exe: BWRAP_EXE, children: []});
  assert.equal(walk("unwrapped", "host", fakeTree(stalledChild)), "same");
  const vanished = hostTree("sandboxed");
  vanished.delete(CLAUDE);
  assert.equal(walk("sandboxed", "bwrap", fakeTree(vanished)), "unavailable");
});

test("a sandbox wrapper is recognised by its executable, not its process name", async () => {
  const {trustedSandboxWrapper} = await import("../src/confinedPeer.ts");
  const {mkdtempSync, writeFileSync, rmSync} = await import("node:fs");
  const {tmpdir} = await import("node:os");
  const {join} = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "hb-wrapper-"));
  try {
    const own = join(dir, "bwrap");
    writeFileSync(own, "fixture");
    assert.equal(trustedSandboxWrapper(own)(own), true);
    assert.equal(trustedSandboxWrapper(null)(own), process.getuid?.() === 0);
    assert.equal(trustedSandboxWrapper(own)(join(dir, "claude")), false);
    assert.equal(trustedSandboxWrapper(null)("/nonexistent/bwrap"), false);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

const watchFixture = (probe: (pid: number, runnerHost: boolean) => "same" | "different" | "pending" | "unavailable", options: {resolvePid?: (beeId: string) => number | null; changed?: () => void; pendingGraceMs?: number} = {}) => {
  const timers: {run: () => void; delayMs: number; cleared: boolean; grace: boolean}[] = [];
  const live = new Set<string>();
  const logs: string[] = [];
  let now = 1_000_000;
  const graceMs = options.pendingGraceMs ?? 0;
  const watch = new CellNamespaceWatch({
    probe, resolvePid: options.resolvePid ?? (() => null), live: beeId => live.has(beeId), changed: () => options.changed?.(), log: line => logs.push(line),
    pendingGraceMs: graceMs, now: () => now,
    setTimer: (run, delayMs) => { const timer = {run, delayMs, cleared: false, grace: false}; timers.push(timer); return timer as never; },
    clearTimer: timer => { (timer as unknown as {cleared: boolean}).cleared = true; },
  });
  const pending = () => timers.filter(timer => !timer.cleared);
  const fire = () => { const next = pending()[0]; assert.ok(next, "a timer is scheduled"); next.cleared = true; now += next.delayMs; next.run(); return next.delayMs; };
  return {watch, live, logs, pending, fire, advance: (ms: number) => { now += ms; }};
};

test("a bwrap child that appears after readiness clears the startup latch on the next re-probe", () => {
  let stage: Stage = "bwrap";
  const f = watchFixture(pid => runtimeUserNamespace(pid, fakeTree(hostTree(stage)), {isSandboxWrapper}));
  f.live.add("bc0bb357");
  f.watch.observe("bc0bb357", BWRAP, 1);
  assert.equal(f.watch.namespace("bc0bb357"), "pending");
  assert.equal(f.watch.unisolated(), true);
  assert.equal(f.fire(), CELL_NAMESPACE_REPROBE_MS[0]);
  assert.equal(f.watch.unisolated(), true);
  stage = "sandboxed";
  assert.equal(f.fire(), CELL_NAMESPACE_REPROBE_MS[1]);
  assert.equal(f.watch.namespace("bc0bb357"), "different");
  assert.equal(f.watch.unisolated(), false);
  assert.equal(f.pending().length, 0);
});

test("a fork caught before exec during the host walk never confirms unisolated execution when bwrap readiness follows in the same generation", () => {
  const stages: Stage[] = ["host", "forked"];
  const f = watchFixture((pid, runnerHost) => {
    const tree = fakeTree(hostTree(runnerHost ? stages.shift() ?? "bwrap" : "sandboxed"));
    return runnerHost ? runnerHostUserNamespace(pid, tree, {isSandboxWrapper}) : runtimeUserNamespace(pid, tree, {isSandboxWrapper});
  }, {resolvePid: () => HOST});
  f.live.add("bee");
  f.watch.observe("bee", null, 7);
  assert.equal(f.watch.namespace("bee"), "pending");
  f.fire();
  assert.equal(f.watch.namespace("bee"), "pending");
  f.watch.observe("bee", BWRAP, 7);
  assert.equal(f.watch.namespace("bee"), "different");
  assert.equal(f.watch.retainedUnisolated(), 0);
  assert.equal(f.watch.unisolated(), false);

  const sequence = ["pending", "same", "different"] as const;
  let index = 0;
  const g = watchFixture(() => sequence[Math.min(index++, sequence.length - 1)]!, {resolvePid: () => HOST});
  g.live.add("bee");
  g.watch.observe("bee", null, 7);
  g.fire();
  assert.equal(g.watch.namespace("bee"), "same");
  g.watch.observe("bee", BWRAP, 7);
  assert.equal(g.watch.namespace("bee"), "different");
  assert.equal(g.watch.retainedUnisolated(), 0, "re-observing the same generation supersedes without retaining");
  assert.equal(g.watch.unisolated(), false);
  const h = watchFixture(() => "same");
  h.live.add("bee");
  h.watch.observe("bee", BWRAP, 7);
  h.watch.observe("bee", BWRAP, 8);
  assert.equal(h.watch.retainedUnisolated(), 1, "a new generation retains the old generation's confirmed unisolated execution");
});

test("verified pending holds strict off only within the startup grace, then fails closed at the boundary", () => {
  let reasons = 0;
  const f = watchFixture(() => "pending", {pendingGraceMs: CELL_NAMESPACE_PENDING_GRACE_MS, changed: () => { reasons++; }});
  f.live.add("bee");
  f.watch.observe("bee", BWRAP, 1);
  assert.equal(f.watch.unisolated(), false);
  const grace = f.pending().find(timer => timer.delayMs === CELL_NAMESPACE_PENDING_GRACE_MS);
  assert.ok(grace, "a timer is armed at the grace boundary");
  f.advance(CELL_NAMESPACE_PENDING_GRACE_MS - 1);
  assert.equal(f.watch.unisolated(), false);
  f.advance(1);
  const before = reasons;
  grace.cleared = true;
  grace.run();
  assert.ok(reasons > before);
  assert.equal(f.watch.unisolated(), true);
  assert.ok(f.logs.some(line => line.includes("cell_userns_pending_grace_expired bee=bee")));
  f.watch.observe("bee", BWRAP, 1);
  assert.equal(f.watch.unisolated(), true, "a same-generation re-observe keeps the original grace start");
  for (const namespace of ["same", "unavailable"] as const) {
    const g = watchFixture(() => namespace, {pendingGraceMs: CELL_NAMESPACE_PENDING_GRACE_MS});
    g.live.add("bee");
    g.watch.observe("bee", BWRAP, 1);
    assert.equal(g.watch.unisolated(), true, namespace);
  }
});

test("a genuinely unisolated Cell stays latched through every re-probe and after its runtime ends", () => {
  let probes = 0;
  const f = watchFixture(pid => { probes++; return runtimeUserNamespace(pid, fakeTree(hostTree("unwrapped")), {isSandboxWrapper}); });
  f.live.add("open-cell");
  f.watch.observe("open-cell", BWRAP, 1);
  assert.equal(f.watch.unisolated(), true);
  const delays: number[] = [];
  while (f.pending().length > 0) { delays.push(f.fire()); assert.equal(f.watch.unisolated(), true); }
  assert.deepEqual(delays, [...CELL_NAMESPACE_REPROBE_MS]);
  assert.equal(probes, CELL_NAMESPACE_REPROBE_MS.length + 1);
  assert.equal(f.watch.namespace("open-cell"), "same");
  assert.ok(f.logs.some(line => line.includes("cell_userns_settled bee=open-cell")));
  f.live.delete("open-cell");
  f.watch.prune();
  assert.equal(f.watch.has("open-cell"), false);
  assert.equal(f.watch.retainedUnisolated(), 1);
  assert.equal(f.watch.unisolated(), true);
});

test("an ended Cell runtime is released unless agent code was seen in the host namespace, and retention is bounded", () => {
  for (const namespace of ["different", "pending", "unavailable"] as const) {
    const f = watchFixture(() => namespace);
    f.live.add("cell");
    f.watch.observe("cell", BWRAP, 1);
    f.live.delete("cell");
    f.watch.prune();
    assert.equal(f.watch.size, 0, namespace);
    assert.equal(f.watch.unisolated(), false, namespace);
    assert.equal(f.pending().length, 0, namespace);
    assert.ok(f.logs.includes(`security.confinement cell_userns_released bee=cell namespace=${namespace}`));
  }
  const f = watchFixture(() => "pending");
  f.live.add("cell");
  f.watch.observe("cell", BWRAP, 1);
  f.live.delete("cell");
  f.fire();
  assert.equal(f.watch.size, 0);
  assert.equal(f.watch.unisolated(), false);
  assert.equal(f.pending().length, 0);

  const many = watchFixture(() => "same");
  for (let i = 0; i < CELL_NAMESPACE_RETAINED_MAX + 10; i++) { many.watch.observe(`bee-${i}`, i + 1, 1); many.watch.ended(`bee-${i}`); }
  assert.equal(many.watch.retainedUnisolated(), CELL_NAMESPACE_RETAINED_MAX + 1);
  assert.equal(many.watch.unisolated(), true);
  assert.equal(many.logs.filter(line => line.includes("overflow=true")).length, 1);
});

test("re-observation and the runner-host fallback re-probe without leaking timers", () => {
  const seen: [number, boolean][] = [];
  let hostPid: number | null = null;
  const f = watchFixture((pid, runnerHost) => { seen.push([pid, runnerHost]); return runnerHostUserNamespace(pid, fakeTree(hostTree("sandboxed")), {isSandboxWrapper}); }, {resolvePid: () => hostPid});
  f.live.add("legacy");
  f.watch.observe("legacy", null, 1);
  assert.equal(f.watch.namespace("legacy"), "unavailable");
  assert.equal(seen.length, 0);
  hostPid = HOST;
  f.fire();
  assert.deepEqual(seen, [[HOST, true]]);
  assert.equal(f.watch.unisolated(), false);
  const g = watchFixture(() => "pending", {pendingGraceMs: CELL_NAMESPACE_PENDING_GRACE_MS});
  g.live.add("cell");
  g.watch.observe("cell", BWRAP, 1);
  g.watch.observe("cell", BWRAP, 1);
  assert.equal(g.pending().length, 2);
  g.watch.dispose();
  assert.equal(g.pending().length, 0);
  assert.equal(g.watch.size, 0);
});

test("the daemon latches strict confinement during a bwrap startup race, unlatches on the re-probe, and keeps host callers out only while unisolated", async () => {
  const {HiveDaemon} = await import("../src/daemon.ts");
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", {value: "linux"});
  try {
    const stages = new Map<string, Stage>([["race", "bwrap"], ["open", "unwrapped"]]);
    const pids = new Map([[BWRAP, "race"], [BWRAP + 100, "open"]]);
    const logs: string[] = [];
    const owner = Object.create(HiveDaemon.prototype) as Record<string, unknown>;
    const f = watchFixture(pid => runtimeUserNamespace(BWRAP, fakeTree(hostTree(stages.get(pids.get(pid)!)!)), {isSandboxWrapper}), {changed: () => (owner.cellNamespacesChanged as () => void).call(owner)});
    const bees = new Map<string, {id: string; substrate: string; cellId: string | null}>([["race", {id: "race", substrate: "cell", cellId: "cell-race"}], ["open", {id: "open", substrate: "cell", cellId: "cell-open"}], ["host", {id: "host", substrate: "hsr", cellId: null}]]);
    Object.assign(owner, {
      store: {getBee: (id: string) => bees.get(id) ?? null, getCell: () => ({state: "ready", sandbox: true}), currentRuntime: () => ({generation: 1})},
      stopping: false, cfg: {nodeKind: "satellite", cellSandbox: true}, confinementReasons: new Set(), log: (line: string) => logs.push(line), cellNamespaces: f.watch,
    });
    const observe = (beeId: string, pid: number) => (owner.observeCellRuntimeNamespace as (beeId: string, pid: number) => void).call(owner, beeId, pid);
    const reasons = owner.confinementReasons as Set<string>;
    const hostCaller = () => peerConfinement(() => classify({platform: "linux"}), {platform: "linux", strict: reasons.size > 0});

    observe("host", 1);
    assert.equal(f.watch.size, 0);
    f.live.add("race");
    observe("race", BWRAP);
    assert.deepEqual([...reasons], ["cell_userns_unisolated"]);
    assert.equal(hostCaller(), "confined");
    stages.set("race", "sandboxed");
    f.fire();
    assert.equal(reasons.size, 0);
    assert.equal(hostCaller(), "unconfined");
    assert.ok(logs.some(line => line.startsWith("security.confinement strict=false")));

    f.live.add("open");
    observe("open", BWRAP + 100);
    assert.equal(reasons.has("cell_userns_unisolated"), true);
    while (f.pending().length > 0) f.fire();
    assert.equal(reasons.has("cell_userns_unisolated"), true);
    assert.equal(hostCaller(), "confined");
    f.live.delete("race");
    f.watch.prune();
    assert.equal(f.watch.has("race"), false);
    assert.equal(reasons.has("cell_userns_unisolated"), true);

    stages.set("race", "bwrap");
    f.live.add("race");
    observe("race", BWRAP);
    assert.equal(f.watch.has("race"), true);
    bees.set("race", {id: "race", substrate: "hsr", cellId: null});
    observe("race", BWRAP);
    assert.equal(f.watch.has("race"), false, "a bee that left the cell substrate is released at once");
  } finally { Object.defineProperty(process, "platform", platform); }
});

test("the daemon's Cell namespace watch releases a runtime the HSR driver no longer retains", async () => {
  const {HiveDaemon} = await import("../src/daemon.ts");
  const {loadNodeConfig} = await import("../src/config.ts");
  const {mkdtempSync, rmSync} = await import("node:fs");
  const {tmpdir} = await import("node:os");
  const {join} = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "hb-cell-userns-"));
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", {value: "linux"});
  const daemon = new HiveDaemon(loadNodeConfig(dir)) as unknown as Record<string, unknown>;
  try {
    const retained = new Set(["cell"]);
    Object.assign(daemon, {
      log: () => {},
      store: {getBee: () => ({id: "cell", substrate: "cell", cellId: "c"}), getCell: () => ({state: "ready", sandbox: true}), currentRuntime: () => null},
      driver: {hasRetainedProcess: (beeId: string) => retained.has(beeId), procOf: () => null},
    });
    const watch = daemon.cellNamespaces as InstanceType<typeof CellNamespaceWatch>;
    const reasons = daemon.confinementReasons as Set<string>;
    (daemon.observeCellRuntimeNamespace as (beeId: string, pid: number | null) => void).call(daemon, "cell", null);
    assert.equal(watch.namespace("cell"), "unavailable");
    assert.equal(reasons.has("cell_userns_unisolated"), true);
    watch.prune();
    assert.equal(watch.has("cell"), true);
    retained.delete("cell");
    watch.prune();
    assert.equal(watch.size, 0);
    assert.equal(reasons.has("cell_userns_unisolated"), false);
  } finally {
    (daemon.cellNamespaces as InstanceType<typeof CellNamespaceWatch>).dispose();
    Object.defineProperty(process, "platform", platform);
    rmSync(dir, {recursive: true, force: true});
  }
});
