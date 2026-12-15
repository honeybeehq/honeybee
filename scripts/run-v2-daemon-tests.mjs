/**
 * v2 daemon/CLI tests: in-process unit files run in parallel; files that spawn
 * a real daemon, tmux seat, or cell stay serial. Cross-file parallelism of the
 * process-spawning group flaked the deploy gate (2026-08-19).
 */
import { execFileSync, spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { signalExitCode, terminateTestProcessTree } from "./test-process-control.mjs";
import { testEnv } from "./test-env.mjs";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));

const UNIT_FILES = new Set([
  "v2/daemon/tests/accounts-service.test.ts",
  "v2/daemon/tests/login-flows.test.ts",
  "v2/daemon/tests/login-worker.test.ts",
  "v2/daemon/tests/config.test.ts",
  "v2/daemon/tests/naming.test.ts",
  "v2/daemon/tests/autoTitle.test.ts",
  "v2/daemon/tests/envelope.test.ts",
  "v2/daemon/tests/loops.test.ts",
  "v2/daemon/tests/handoff.test.ts",
  "v2/daemon/tests/actions.test.ts",
  "v2/daemon/tests/relocate-session.test.ts",
  "v2/daemon/tests/service.test.ts",
  "v2/daemon/tests/telemetry.test.ts",
  "v2/daemon/tests/auth-resume.test.ts",
  "v2/daemon/tests/gateway-mcp-seed.test.ts",
  "v2/daemon/tests/claude-connectors.test.ts",
  "v2/daemon/tests/claude-connectors-daemon.test.ts",
]);

function listTests(dir, prefix) {
  return readdirSync(join(root, dir))
    .filter((name) => name.endsWith(".test.ts"))
    .map((name) => `${prefix}/${name}`)
    .sort();
}

const daemonTests = listTests("v2/daemon/tests", "v2/daemon/tests");
const cliTests = listTests("v2/cli/tests", "v2/cli/tests");
for (const path of UNIT_FILES) {
  if (!daemonTests.includes(path)) throw new Error(`v2 daemon unit file missing: ${path}`);
}
const unitFiles = daemonTests.filter((path) => UNIT_FILES.has(path));
const intFiles = [...daemonTests.filter((path) => !UNIT_FILES.has(path)), ...cliTests];

const forwarded = process.argv.slice(2);
const requestedFiles = forwarded.filter((arg) => /\.test\.ts$/.test(arg));
const nodeArgs = forwarded.filter((arg) => !requestedFiles.includes(arg));
const unitConcurrency = process.env.HIVE_TEST_CONCURRENCY?.trim() || "8";
const reporter = process.env.HIVE_TEST_REPORTER?.trim();
const fileTimeoutMs = Number(process.env.HIVE_TEST_FILE_TIMEOUT_MS ?? 600_000);
if (!Number.isSafeInteger(fileTimeoutMs) || fileTimeoutMs <= 0) throw new Error("HIVE_TEST_FILE_TIMEOUT_MS must be a positive integer");

function captureDescendants(pid) {
  const rows = execFileSync("ps", ["-axo", "pid=,ppid=,lstart="], { encoding: "utf8" }).trim().split("\n").map(line => {
    const fields = line.trim().split(/\s+/);
    return { pid: Number(fields[0]), parent: Number(fields[1]), birth: fields.slice(2).join(" ") };
  });
  const owned = new Set([pid]);
  for (;;) {
    const before = owned.size;
    for (const row of rows) if (owned.has(row.parent)) owned.add(row.pid);
    if (owned.size === before) break;
  }
  return rows.filter(row => owned.has(row.pid));
}

function killCapturedDescendants(rows) {
  for (const row of rows.reverse()) {
    try {
      if (execFileSync("ps", ["-p", String(row.pid), "-o", "lstart="], { encoding: "utf8" }).trim().replace(/\s+/g, " ") === row.birth) process.kill(row.pid, "SIGKILL");
    } catch (error) {
      if (error?.code !== "ESRCH" && !error?.status) throw error;
    }
  }
}

async function runGroup(files, concurrency, extraArgs = []) {
  if (files.length === 0) return 0;
  const child = spawn(
    process.execPath,
    [
      "--test",
      `--test-concurrency=${concurrency}`,
      ...(reporter ? [`--test-reporter=${reporter}`] : []),
      ...extraArgs,
      ...nodeArgs,
      ...files,
    ],
    {
      cwd: root,
      stdio: "inherit",
      detached: process.platform !== "win32",
      env: testEnv(),
    },
  );

  let timedOut = false;
  let requestedSignal;
  let termination;
  const forwardSignal = (signal) => {
    requestedSignal ??= signal;
    if (!termination) {
      const descendants = process.platform === "win32" ? [] : captureDescendants(child.pid);
      termination = terminateTestProcessTree(child, signal).finally(() => killCapturedDescendants(descendants));
    }
  };
  const forwardInterrupt = () => forwardSignal("SIGINT");
  const forwardTermination = () => forwardSignal("SIGTERM");
  process.once("SIGINT", forwardInterrupt);
  process.once("SIGTERM", forwardTermination);
  const deadline = setTimeout(() => {
    timedOut = true;
    console.error(`v2 daemon test file deadline (${fileTimeoutMs}ms): ${files.join(", ")}`);
    forwardSignal("SIGTERM");
  }, fileTimeoutMs);
  const result = await new Promise((resolveExit) => {
    child.once("error", (error) => resolveExit({ error }));
    child.once("exit", (code, signal) => resolveExit({ code, signal }));
  });
  clearTimeout(deadline);
  process.removeListener("SIGINT", forwardInterrupt);
  process.removeListener("SIGTERM", forwardTermination);
  if (termination) await termination;
  if (result.error) throw result.error;
  if (timedOut) return 124;
  if (requestedSignal) return signalExitCode(requestedSignal);
  if (result.signal) {
    await terminateTestProcessTree(child, result.signal);
    return signalExitCode(result.signal);
  }
  return result.code ?? 1;
}

async function runSerial(files) {
  const failed = [];
  for (const file of files) {
    const result = await runGroup([file], "1");
    if (result) failed.push({ file, result });
  }
  if (failed.length === 0) return 0;
  console.error(`v2 daemon/cli test files failed (${failed.length} of ${files.length}):`);
  for (const { file, result } of failed) console.error(`  ${file} (exit ${result})`);
  return failed[0].result;
}

if (requestedFiles.length > 0) {
  const unknown = requestedFiles.filter((path) => !daemonTests.includes(path) && !cliTests.includes(path));
  if (unknown.length > 0) throw new Error(`unknown v2 daemon/cli test file: ${unknown.join(", ")}`);
  const unit = requestedFiles.filter((path) => UNIT_FILES.has(path));
  const serial = requestedFiles.filter((path) => !UNIT_FILES.has(path));
  const unitResult = await runGroup(unit, unitConcurrency, ["--test-isolation=none"]);
  const intResult = await runSerial(serial);
  process.exitCode = unitResult || intResult;
} else {
  const unitResult = await runGroup(unitFiles, unitConcurrency, ["--test-isolation=none"]);
  const intResult = await runSerial(intFiles);
  process.exitCode = unitResult || intResult;
}
