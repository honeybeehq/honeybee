import "../../core/tests/hostBeeEnv.ts";
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { checkDaemonNode, nodePinFile, nodeProbeFailureFile, nodeRepairFile, persistNodePin, probeNativeNode, type DaemonNodeCheck } from "../../core/src/nodeRuntime.ts";
import { ConfigError, defaultDataDir } from "../src/config.ts";
import { DAEMON_EXIT_TEMPFAIL, gateDaemonNode, heldExitStatus, NODE_PROBE_RETRY_DELAYS_MS, resolveDaemonConfig, runDaemon } from "../src/main.ts";
import { HELD_EXIT_STATUS, HELD_EXIT_STATUS_ENV, renderSystemdUnit } from "../src/service.ts";

async function withEntryDir(fn: (root: string) => void | Promise<void>): Promise<void> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hb-entry-path-")));
  const previousCwd = process.cwd(), previousDataDir = process.env.HIVE_V2_DATA_DIR;
  process.chdir(root);
  process.env.HIVE_V2_DATA_DIR = join(root, "default");
  try { await fn(root); }
  finally {
    process.chdir(previousCwd);
    if (previousDataDir === undefined) delete process.env.HIVE_V2_DATA_DIR;
    else process.env.HIVE_V2_DATA_DIR = previousDataDir;
    rmSync(root, { recursive: true, force: true });
  }
}

for (const source of ["flag", "env"] as const) test(`daemon entry resolves relative ${source} data-dir before config and Node pin effects`, async () => {
  await withEntryDir(async root => {
    const data = join(root, "data");
    const args = source === "flag" ? { dataDir: "./data" } : {};
    if (source === "env") process.env.HIVE_V2_DATA_DIR = "./data";
    assert.equal(resolveDaemonConfig(args).dataDir, data);
    assert.deepEqual(readdirSync(root), []);
    const pin = probeNativeNode(process.execPath);
    mkdirSync(data);
    persistNodePin(data, { ...pin, version: "0.0.0" });
    writeFileSync(join(data, "config.json"), JSON.stringify({ tickMs: 71 }));
    assert.equal(resolveDaemonConfig(args).tickMs, 71);
    assert.equal(await runDaemon(source === "flag" ? ["--data-dir", "./data"] : []), 0);
    assert.equal(JSON.parse(readFileSync(nodeRepairFile(data), "utf8")).state, "held");
    assert.deepEqual(readdirSync(root).sort(), ["data", "node-runtime-held.json", "node-runtime.json"]);
    assert.equal(existsSync(join(data, "core.sqlite3")), false);
    assert.equal(existsSync(join(data, "hived.sock")), false);
  });
});

test("daemon entry without a data-dir flag keeps defaultDataDir", async () => {
  await withEntryDir(root => {
    assert.equal(resolveDaemonConfig({}).dataDir, defaultDataDir());
    assert.equal(resolveDaemonConfig({}).dataDir, join(root, "default"));
    assert.deepEqual(readdirSync(root), []);
  });
});

for (const cwd of ["fixture", "/"] as const) {
  for (const invalid of ["empty flag", "empty env", "missing value", "option as value", "filesystem root"] as const) {
    test(`daemon entry refuses ${invalid} before any write with cwd ${cwd}`, async () => {
      await withEntryDir(async root => {
        if (cwd === "/") process.chdir("/");
        if (invalid === "empty env") process.env.HIVE_V2_DATA_DIR = "";
        const argv = invalid === "empty flag" ? ["--data-dir", ""]
          : invalid === "missing value" ? ["--data-dir"]
          : invalid === "filesystem root" ? ["--data-dir", "/"]
          : invalid === "option as value" ? ["--data-dir", "--socket", "./socket"] : [];
        const beforeRoot = readdirSync(root).sort(), beforeCwd = readdirSync(process.cwd()).sort();
        const expected = invalid === "filesystem root" ? "daemon run: --data-dir / HIVE_V2_DATA_DIR must use a nested directory, not the filesystem root or its direct child" : "daemon run: --data-dir requires a non-empty path";
        await assert.rejects(runDaemon(argv), (error: unknown) => error instanceof ConfigError && error.message === expected);
        assert.deepEqual(readdirSync(root).sort(), beforeRoot);
        assert.deepEqual(readdirSync(process.cwd()).sort(), beforeCwd);
      });
    });
  }
}

test("daemon entry refuses a relative path resolving to root before Node pin effects", async () => {
  await withEntryDir(async root => {
    process.chdir("/");
    const before = readdirSync("/").sort();
    await assert.rejects(runDaemon(["--data-dir", "."]), (error: unknown) => error instanceof ConfigError && error.message === "daemon run: --data-dir / HIVE_V2_DATA_DIR must use a nested directory, not the filesystem root or its direct child");
    assert.deepEqual(readdirSync("/").sort(), before);
    assert.deepEqual(readdirSync(root), []);
  });
});

for (const source of ["absolute flag", "relative flag", "env"] as const) test(`daemon entry refuses a root child from ${source} before filesystem effects`, async () => {
  await withEntryDir(async root => {
    process.chdir("/");
    const before = readdirSync("/").sort();
    if (source === "env") process.env.HIVE_V2_DATA_DIR = "/x";
    const argv = source === "env" ? [] : ["--data-dir", source === "absolute flag" ? "/x" : "x"];
    const attempts: string[] = [];
    const methods = ["mkdirSync", "openSync", "renameSync", "rmSync"] as const;
    const spies = methods.map(method => mock.method(fs, method, () => { attempts.push(method); throw new Error(`unexpected ${method}`); }));
    syncBuiltinESMExports();
    try {
      await assert.rejects(runDaemon(argv), (error: unknown) => error instanceof ConfigError && "code" in error && error.code === "invalid_runtime_root" && error.message.includes("nested directory"));
      assert.deepEqual(attempts, []);
    } finally {
      for (const spy of spies) spy.mock.restore();
      syncBuiltinESMExports();
    }
    assert.deepEqual(readdirSync("/").sort(), before);
    assert.deepEqual(readdirSync(root), []);
  });
});

for (const corrupt of [false, true]) test(`daemon entry holds before store/socket open on ${corrupt ? "corrupt record" : "identity drift"}`, async () => {
  const root = mkdtempSync(join(tmpdir(), "hb-node-entry-")), data = join(root, "v2");
  try {
    const pin = probeNativeNode(process.execPath);
    persistNodePin(data, { ...pin, version: "0.0.0" });
    if (corrupt) writeFileSync(nodePinFile(data), "corrupt JSON");
    assert.equal(await runDaemon(["--data-dir", data]), 0);
    assert.equal(existsSync(join(data, "core.sqlite3")), false);
    assert.equal(existsSync(join(data, "hived.sock")), false);
    const hold = JSON.parse(readFileSync(nodeRepairFile(data), "utf8"));
    assert.equal(hold.state, "held");
    assert.equal(hold.failure.classification, "permanent");
    assert.match(hold.detail, corrupt ? /JSON/ : /identity drift/);
    persistNodePin(data, pin);
    assert.equal(checkDaemonNode(data, true).state, "ready");
    assert.equal(existsSync(nodeRepairFile(data)), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------------------
// Startup exit contract (netcup-2, 2026-11-25): a transient probe failure
// retries, then exits non-zero without a hold so Restart=on-failure recovers;
// only a permanent hold persists, exiting with the unit's no-restart status.
// ---------------------------------------------------------------------------

async function withNodeFixture(fn: (root: string, data: string) => Promise<void>): Promise<void> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hb-node-gate-"))), data = join(root, "v2");
  try { await fn(root, data); } finally { rmSync(root, { recursive: true, force: true }); }
}

async function captureStderr<T>(fn: () => Promise<T>): Promise<{ value: T; stderr: string }> {
  const chunks: string[] = [];
  const spy = mock.method(process.stderr, "write", (chunk: unknown) => { chunks.push(String(chunk)); return true; });
  try { return { value: await fn(), stderr: chunks.join("") }; } finally { spy.mock.restore(); }
}

function persistFakePin(data: string, node: string): void {
  persistNodePin(data, { path: node, version: "24.18.0", sha256: createHash("sha256").update(readFileSync(node)).digest("hex") });
}

/** Fake Node SIGKILLed (as by the OOM killer) while its budget is positive. */
function oomKilledNode(root: string, failures: number): { node: string; budget: string } {
  const node = join(root, "node-pressure"), budget = join(root, "budget");
  writeFileSync(budget, `${failures}\n`);
  writeFileSync(node, `#!/bin/sh\nn=$(cat '${budget}')\nif [ "$n" -gt 0 ]; then echo $((n - 1)) > '${budget}'; echo 'killed under memory pressure' >&2; kill -9 $$; fi\nprintf '{"node":"24.18.0","execPath":"${node}"}'\n`, { mode: 0o755 });
  return { node, budget };
}

const fakeCheck = (dir: string, options: { timeoutMs?: number }): DaemonNodeCheck => checkDaemonNode(dir, false, options);

test("runDaemon: a timed-out probe retries, then exits non-zero without a hold or store effects", async () => {
  await withNodeFixture(async (root, data) => {
    // A real native Node copy whose probe cannot finish inside a 1ms budget.
    const node = join(root, "node-real");
    copyFileSync(process.execPath, node);
    chmodSync(node, 0o755);
    persistNodePin(data, { ...probeNativeNode(process.execPath), path: node });
    const sleeps: number[] = [];
    const { value, stderr } = await captureStderr(() => runDaemon(["--data-dir", data], { nodeProbeTimeoutMs: 1, nodeRetryDelaysMs: [5, 7], sleep: async ms => { sleeps.push(ms); } }));
    assert.equal(value, DAEMON_EXIT_TEMPFAIL);
    assert.deepEqual(sleeps, [5, 7]);
    assert.equal(existsSync(nodeRepairFile(data)), false, "a transient failure must never persist a hold");
    assert.equal(existsSync(join(data, "core.sqlite3")), false);
    assert.equal(existsSync(join(data, "hived.sock")), false);
    assert.match(stderr, /attempt 1\/3 failed transiently: HIVE_NODE_PATH identity probe failed for .*node-real \(timed out after 1ms; code ETIMEDOUT/);
    assert.match(stderr, /"code":"ETIMEDOUT"/);
    assert.match(stderr, /"signal":"SIGTERM"/);
    assert.match(stderr, /exiting 75 without a hold/);
    const record = JSON.parse(readFileSync(nodeProbeFailureFile(data), "utf8"));
    assert.equal(record.state, "exited");
    assert.equal(record.reason, "node_probe_transient");
    assert.equal(record.attempt, 3);
    assert.equal(record.exitStatus, DAEMON_EXIT_TEMPFAIL);
    assert.equal(record.failure.classification, "transient");
    assert.equal(record.failure.code, "ETIMEDOUT");
    assert.equal(record.failure.timedOut, true);
  });
});

test("gateDaemonNode: SIGKILLed probes under pressure retry and recover without a hold", async () => {
  await withNodeFixture(async (root, data) => {
    const { node } = oomKilledNode(root, 2);
    persistFakePin(data, node);
    const sleeps: number[] = [];
    const { value, stderr } = await captureStderr(() => gateDaemonNode(data, { checkNode: fakeCheck, nodeRetryDelaysMs: [11, 13, 17], sleep: async ms => { sleeps.push(ms); } }));
    assert.equal(value, null, "the daemon proceeds once the probe passes");
    assert.deepEqual(sleeps, [11, 13]);
    assert.match(stderr, /attempt 1\/4 failed transiently: .*signal SIGKILL; stderr "killed under memory pressure"/);
    assert.match(stderr, /recovered on attempt 3\/4/);
    assert.equal(existsSync(nodeRepairFile(data)), false);
    assert.equal(existsSync(nodeProbeFailureFile(data)), false, "recovery clears the transient record");
  });
});

test("gateDaemonNode: exhausted transient retries exit non-zero, and the next service restart recovers", async () => {
  await withNodeFixture(async (root, data) => {
    const { node, budget } = oomKilledNode(root, 1000);
    persistFakePin(data, node);
    const deps = { checkNode: fakeCheck, nodeRetryDelaysMs: [0, 0], sleep: async () => {}, env: { [HELD_EXIT_STATUS_ENV]: String(HELD_EXIT_STATUS) } };
    const exhausted = await captureStderr(() => gateDaemonNode(data, deps));
    assert.equal(exhausted.value, DAEMON_EXIT_TEMPFAIL, "transient exhaustion is a restartable failure even under a unit that prevents held restarts");
    assert.notEqual(exhausted.value, HELD_EXIT_STATUS);
    assert.equal(existsSync(nodeRepairFile(data)), false);
    assert.equal(JSON.parse(readFileSync(nodeProbeFailureFile(data), "utf8")).failure.signal, "SIGKILL");
    // Memory pressure subsides; systemd's Restart=on-failure starts the daemon again.
    writeFileSync(budget, "0\n");
    assert.equal((await captureStderr(() => gateDaemonNode(data, deps))).value, null);
    assert.equal(existsSync(nodeProbeFailureFile(data)), false);
  });
});

test("gateDaemonNode: a genuine non-native interpreter holds at once with its preserved reason", async () => {
  await withNodeFixture(async (root, data) => {
    const electron = join(root, "electron");
    writeFileSync(electron, `#!/bin/sh\nprintf '{"node":"24.18.0","electron":"40.0.0","execPath":"${electron}"}'\n`, { mode: 0o755 });
    persistFakePin(data, electron);
    const sleeps: number[] = [];
    for (const [env, expected] of [[{}, 0], [{ [HELD_EXIT_STATUS_ENV]: "78" }, 78], [{ [HELD_EXIT_STATUS_ENV]: "1" }, 0]] as const) {
      const { value, stderr } = await captureStderr(() => gateDaemonNode(data, { checkNode: fakeCheck, sleep: async ms => { sleeps.push(ms); }, env }));
      assert.equal(value, expected);
      assert.match(stderr, /hived held, needs repair: HIVE_NODE_PATH identity probe refused Electron/);
      assert.match(stderr, new RegExp(`exiting ${expected};`));
    }
    assert.deepEqual(sleeps, [], "a permanent hold never retries");
    const hold = JSON.parse(readFileSync(nodeRepairFile(data), "utf8"));
    assert.equal(hold.state, "held");
    assert.equal(hold.reason, "node_pin_invalid");
    assert.match(hold.detail, /refused Electron/);
    assert.equal(hold.failure.classification, "permanent");

    const broken = join(root, "wrong-abi");
    writeFileSync(broken, "#!/bin/sh\necho 'wrong ABI: cannot execute' >&2\nexit 126\n", { mode: 0o755 });
    persistFakePin(data, broken);
    assert.equal((await captureStderr(() => gateDaemonNode(data, { checkNode: fakeCheck }))).value, 0);
    const brokenHold = JSON.parse(readFileSync(nodeRepairFile(data), "utf8"));
    assert.equal(brokenHold.failure.exitStatus, 126);
    assert.equal(brokenHold.failure.stderr, "wrong ABI: cannot execute");
  });
});

test("held exit status is declared by the systemd unit that prevents restarting it", () => {
  assert.equal(heldExitStatus({}), 0, "launchd and legacy units only stay down on a clean exit");
  assert.equal(heldExitStatus({ [HELD_EXIT_STATUS_ENV]: "78" }), HELD_EXIT_STATUS);
  assert.equal(heldExitStatus({ [HELD_EXIT_STATUS_ENV]: "75" }), 0, "only the paired status is honored");
  const unit = renderSystemdUnit({ label: "hb.test", execArgs: ["/node", "/cli.js"], logPath: "/log", env: { [HELD_EXIT_STATUS_ENV]: "1" } });
  assert.match(unit, new RegExp(`^RestartPreventExitStatus=${HELD_EXIT_STATUS}$`, "m"));
  assert.match(unit, new RegExp(`^Environment="${HELD_EXIT_STATUS_ENV}=${HELD_EXIT_STATUS}"$`, "m"));
  assert.doesNotMatch(unit, new RegExp(`${HELD_EXIT_STATUS_ENV}=1`));
  assert.doesNotMatch(unit, /RestartPreventExitStatus=.*75/, "transient exits must stay restartable");
  // Each exhausted transient start outlasts systemd's default 10s start-limit window (5 starts), so the restart loop self-heals.
  assert.ok(NODE_PROBE_RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0) >= 15_000);
});
