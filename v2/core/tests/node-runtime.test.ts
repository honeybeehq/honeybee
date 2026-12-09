import assert from "node:assert/strict";
import { test } from "node:test";
import { appendFileSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { checkDaemonNode, childNodePath, nativeNodeEnv, nodeCheckFailure, NodeProbeError, nodePinFile, nodeProbeFailureFile, nodeRepairFile, persistNodePin, probeNativeNode, resolveNodePin, withoutInspectorArgs, type NodeCheckFailure } from "../src/nodeRuntime.ts";
import { copyNodeExecutable } from "./helpers.ts";

function fixture(run: (dir: string) => void): void {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "hb-pin-")));
  try { run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("fresh service pin requires explicit managed node and refuses Electron", () => fixture(dir => {
  assert.throws(() => resolveNodePin(join(dir, "v2"), {}), /HIVE_NODE_PATH required/);
  assert.throws(() => probeNativeNode("/Applications/Apiary.app/Contents/MacOS/Apiary"), /never Electron/);
  assert.throws(() => probeNativeNode("node"), /absolute native Node/);
  const electron = join(dir, "electron");
  writeFileSync(electron, '#!/bin/sh\nprintf \'{"node":"24.18.0","electron":"40.0.0","execPath":"' + electron + '"}\'\n', { mode: 0o755 });
  assert.throws(() => probeNativeNode(electron), /refused Electron/);
}));

test("pin persists resolved executable identity and refuses version or byte drift", () => fixture(dir => {
  const node = join(dir, "node-24"), link = join(dir, "node"), data = join(dir, "v2");
  copyNodeExecutable(node);
  symlinkSync(node, link);
  const pin = resolveNodePin(data, { HIVE_NODE_PATH: link });
  assert.equal(pin.path, node);
  assert.equal(pin.version, process.versions.node);
  assert.match(pin.sha256, /^[a-f0-9]{64}$/);
  persistNodePin(data, pin);
  assert.deepEqual(JSON.parse(readFileSync(nodePinFile(data), "utf8")), pin);
  assert.deepEqual(resolveNodePin(data, {}), pin);
  assert.throws(() => resolveNodePin(data, { HIVE_NODE_VERSION: "0.0.0" }), /identity drift/);
  persistNodePin(data, { ...pin, sha256: "0".repeat(64) });
  assert.throws(() => resolveNodePin(data, {}), /identity drift/);
  persistNodePin(data, { ...pin, version: "0.0.0" });
  assert.throws(() => resolveNodePin(data, {}), /identity drift/);
  persistNodePin(data, pin);
  appendFileSync(node, "changed bytes");
  assert.throws(() => resolveNodePin(data, {}), /identity drift|identity probe failed/);
}));

test("runtime environment and inspector arguments are scrubbed", () => {
  assert.deepEqual(nativeNodeEnv({ PATH: "/bin", ELECTRON_RUN_AS_NODE: "1", NODE_OPTIONS: "--inspect" }), { PATH: "/bin" });
  assert.deepEqual(withoutInspectorArgs(["--inspect", "--inspect-brk=0", "--inspect-port=9229", "--import", "tsx", "--debug=123"]), ["--import", "tsx"]);
});

test("foreground helpers discover the persisted pin without inherited service environment", () => fixture(dir => {
  const keys = ["HIVE_NODE_PATH", "HIVE_NODE_VERSION", "HIVE_NODE_SHA256", "HIVE_STORE_ROOT", "HIVE_V2_DATA_DIR"];
  const saved = new Map(keys.map(key => [key, process.env[key]]));
  try {
    for (const key of keys) delete process.env[key];
    process.env.HIVE_STORE_ROOT = dir;
    const node = join(dir, "node-pinned");
    copyNodeExecutable(node);
    const pin = probeNativeNode(node);
    persistNodePin(join(dir, "v2"), pin);
    assert.equal(childNodePath(), node);
    persistNodePin(join(dir, "v2"), { ...pin, version: "0.0.0" });
    assert.throws(() => childNodePath(), /identity drift/);
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}));

test("a recorded real executable replaced by a symlink cannot silently move the pin", () => fixture(dir => {
  const node = join(dir, "node-pinned"), moved = join(dir, "node-moved"), data = join(dir, "v2");
  copyNodeExecutable(node);
  persistNodePin(data, probeNativeNode(node));
  renameSync(node, moved);
  symlinkSync(moved, node);
  assert.throws(() => resolveNodePin(data, {}), /identity drift/);
}));

test("only an explicit different HIVE_NODE_PATH permits installer migration", () => fixture(dir => {
  const node = join(dir, "node-other"), data = join(dir, "v2");
  copyNodeExecutable(node);
  persistNodePin(data, probeNativeNode(process.execPath));
  assert.throws(() => resolveNodePin(data, { HIVE_NODE_PATH: "/Applications/Apiary.app/Contents/MacOS/Apiary" }, undefined, true), /never Electron/);
  assert.throws(() => resolveNodePin(data, {}, node, true), /identity drift/);
  assert.throws(() => resolveNodePin(data, { HIVE_NODE_PATH: node }), /identity drift/);
  assert.equal(resolveNodePin(data, { HIVE_NODE_PATH: node }, node, true).path, node);
}));

test("aliases to the recorded executable cannot migrate changed bytes", () => fixture(dir => {
  const node = join(dir, "node"), alias = join(dir, "alias"), data = join(dir, "v2");
  copyNodeExecutable(node);
  persistNodePin(data, probeNativeNode(node));
  symlinkSync(node, alias);
  appendFileSync(node, "changed bytes");
  for (const path of [alias, `${dir}/./node`]) {
    assert.throws(() => resolveNodePin(data, { HIVE_NODE_PATH: path }, undefined, true), /identity drift|identity probe failed/);
  }
}));

test("an unchanged executable is probed once per process; a rewritten one is probed again", () => fixture(dir => {
  const node = join(dir, "counting-node"), runs = join(dir, "runs");
  const script = `#!/bin/sh\necho run >> '${runs}'\nprintf '{"node":"24.18.0","execPath":"${node}"}'\n`;
  writeFileSync(node, script, { mode: 0o755 });
  const count = (): number => readFileSync(runs, "utf8").split("\n").filter(Boolean).length;
  const first = probeNativeNode(node);
  assert.deepEqual(probeNativeNode(node), first);
  assert.equal(count(), 1);
  writeFileSync(node, `${script}# rewritten\n`, { mode: 0o755 });
  assert.notEqual(probeNativeNode(node).sha256, first.sha256);
  assert.equal(count(), 2);
}));

// ---------------------------------------------------------------------------
// netcup-2 (2026-11-25): a probe that failed under memory pressure discarded
// its subprocess evidence and bricked the daemon into a hold. These pin the
// preserved evidence and the transient/permanent classification.
// ---------------------------------------------------------------------------

function fakeNode(dir: string, name: string, body: string): string {
  const path = join(dir, name);
  writeFileSync(path, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return path;
}

function probeFailure(path: string, timeoutMs?: number): { error: NodeProbeError; failure: NodeCheckFailure } {
  try { probeNativeNode(path, timeoutMs === undefined ? {} : { timeoutMs }); }
  catch (error) {
    assert.ok(error instanceof NodeProbeError, `expected NodeProbeError, got ${String(error)}`);
    return { error, failure: error.failure };
  }
  assert.fail(`probe of ${path} unexpectedly succeeded`);
}

test("identity probe preserves signal, timeout, exit status and stderr evidence", () => fixture(dir => {
  const killed = probeFailure(fakeNode(dir, "oom-killed", "echo 'starting' >&2\nkill -9 $$"));
  assert.equal(killed.failure.classification, "transient");
  assert.equal(killed.failure.signal, "SIGKILL");
  assert.equal(killed.failure.exitStatus, null);
  assert.equal(killed.failure.stderr, "starting");
  assert.match(killed.error.message, /identity probe failed for .*oom-killed \(signal SIGKILL; stderr "starting"\): transient host failure/);

  const slow = probeFailure(fakeNode(dir, "stalled", "exec sleep 5"), 150);
  assert.equal(slow.failure.classification, "transient");
  assert.equal(slow.failure.code, "ETIMEDOUT");
  assert.equal(slow.failure.timedOut, true);
  assert.equal(slow.failure.timeoutMs, 150);
  assert.equal(slow.failure.signal, "SIGTERM");
  assert.match(slow.error.message, /timed out after 150ms; code ETIMEDOUT \(errno -?\d+\); signal SIGTERM/);

  const oom = probeFailure(fakeNode(dir, "v8-oom", "echo 'FATAL ERROR: Allocation failed - JavaScript heap out of memory' >&2\nkill -ABRT $$"));
  assert.equal(oom.failure.classification, "transient");
  assert.equal(oom.failure.signal, "SIGABRT");
  assert.match(oom.error.message, /heap out of memory/);

  const enomem = probeFailure(fakeNode(dir, "enomem-exit", "echo 'node: Cannot allocate memory' >&2\nexit 1"));
  assert.equal(enomem.failure.classification, "transient");
  assert.equal(enomem.failure.exitStatus, 1);

  const broken = probeFailure(fakeNode(dir, "broken", "echo 'boom: not a node' >&2\nexit 3"));
  assert.equal(broken.failure.classification, "permanent");
  assert.equal(broken.failure.exitStatus, 3);
  assert.equal(broken.failure.stderr, "boom: not a node");
  assert.match(broken.error.message, /exit status 3; stderr "boom: not a node"\): a native Node executable is required/);

  const segv = probeFailure(fakeNode(dir, "faulting", "kill -SEGV $$"));
  assert.equal(segv.failure.classification, "permanent", "fault signals mean the binary cannot run here");

  const garbage = probeFailure(fakeNode(dir, "garbage", "printf 'hello'"));
  assert.equal(garbage.failure.classification, "permanent");
  assert.equal(garbage.failure.stdout, "hello");

  const noisy = probeFailure(fakeNode(dir, "noisy", `printf '%0700d' 0 >&2\nexit 2`));
  assert.equal(noisy.failure.stderr?.length, 513, "stderr is clipped to 512 characters plus an ellipsis");
  assert.ok(noisy.failure.stderr?.endsWith("…"));
}));

function persistFakePin(data: string, node: string, version = "24.18.0"): void {
  persistNodePin(data, { path: node, version, sha256: createHash("sha256").update(readFileSync(node)).digest("hex") });
}

/** A fake Node that is SIGKILLed while `budget` holds a positive count, then answers its identity. */
function flakyNode(dir: string, name: string, failures: number): { node: string; budget: string } {
  const node = join(dir, name), budget = join(dir, `${name}.budget`);
  writeFileSync(budget, `${failures}\n`);
  writeFileSync(node, `#!/bin/sh\nn=$(cat '${budget}')\nif [ "$n" -gt 0 ]; then echo $((n - 1)) > '${budget}'; echo 'killed under pressure' >&2; kill -9 $$; fi\nprintf '{"node":"24.18.0","execPath":"${node}"}'\n`, { mode: 0o755 });
  return { node, budget };
}

test("a transient pin check never persists a hold and clears on the next success", () => fixture(dir => {
  const data = join(dir, "v2");
  const { node } = flakyNode(dir, "node-flaky", 1);
  persistFakePin(data, node);
  writeFileSync(nodeProbeFailureFile(data), "{}\n");
  const first = checkDaemonNode(data);
  assert.equal(first.state, "transient");
  assert.ok(first.state === "transient" && first.failure.signal === "SIGKILL" && first.failure.stderr === "killed under pressure");
  assert.equal(existsSync(nodeRepairFile(data)), false, "transient failure must not write a hold");
  const second = checkDaemonNode(data);
  assert.equal(second.state, "ready");
  assert.equal(existsSync(nodeProbeFailureFile(data)), false, "success clears the transient record");
}));

test("transient fs resource errors are classified transient; corrupt records stay permanent", () => fixture(dir => {
  const data = join(dir, "v2");
  persistFakePin(data, fakeNode(dir, "node", `printf '{"node":"24.18.0","execPath":"${join(dir, "node")}"}'`));
  const enomem = Object.assign(new Error("ENOMEM: not enough memory, open '/x'"), { code: "ENOMEM", errno: -12, syscall: "open" });
  assert.deepEqual(nodeCheckFailure(enomem), { classification: "transient", message: enomem.message, code: "ENOMEM", errno: -12, syscall: "open" });
  assert.equal(nodeCheckFailure(Object.assign(new Error("ENOENT"), { code: "ENOENT" })).classification, "permanent");
  writeFileSync(nodePinFile(data), "corrupt JSON");
  const corrupt = checkDaemonNode(data);
  assert.equal(corrupt.state, "held");
  assert.equal(JSON.parse(readFileSync(nodeRepairFile(data), "utf8")).failure.classification, "permanent");
}));

test("a genuinely invalid interpreter holds with its preserved reason", () => fixture(dir => {
  const data = join(dir, "v2");
  const electron = fakeNode(dir, "electron", `printf '{"node":"24.18.0","electron":"40.0.0","execPath":"${join(dir, "electron")}"}'`);
  persistFakePin(data, electron);
  const electronHold = checkDaemonNode(data);
  assert.equal(electronHold.state, "held");
  const record = JSON.parse(readFileSync(nodeRepairFile(data), "utf8"));
  assert.equal(record.state, "held");
  assert.equal(record.reason, "node_pin_invalid");
  assert.match(record.detail, /refused Electron/);
  assert.equal(record.failure.classification, "permanent");

  const broken = fakeNode(dir, "not-node", "echo 'exec format: wrong ABI' >&2\nexit 126");
  persistFakePin(data, broken);
  const brokenHold = checkDaemonNode(data);
  assert.equal(brokenHold.state, "held");
  const brokenRecord = JSON.parse(readFileSync(nodeRepairFile(data), "utf8"));
  assert.equal(brokenRecord.failure.exitStatus, 126);
  assert.equal(brokenRecord.failure.stderr, "exec format: wrong ABI");
  assert.match(brokenRecord.detail, /exit status 126; stderr "exec format: wrong ABI"/);

  const valid = fakeNode(dir, "valid", `printf '{"node":"24.18.0","execPath":"${join(dir, "valid")}"}'`);
  persistFakePin(data, valid, "0.0.0");
  const drift = checkDaemonNode(data);
  assert.ok(drift.state === "held" && /identity drift/.test(drift.detail));
}));
