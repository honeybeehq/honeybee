// A fake `agy` for the /usage limits probe tests. Never a real agy.
// AGY_STUB_LOG: append one JSON line per call (argv, the env the probe
// controls, whether stdin is closed, whether the account's token is under HOME).
// AGY_STUB_MODE_FILE: {mode, usage, version?} chooses the answer.
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, fstatSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const argv = process.argv.slice(2);
const control = JSON.parse(readFileSync(process.env.AGY_STUB_MODE_FILE, "utf8"));
const pick = (name) => process.env[name] ?? null;
let stdin = "open";
try {
  const stat = fstatSync(0);
  stdin = stat.isCharacterDevice() && !process.stdin.isTTY ? "closed" : stat.isFIFO() || stat.isSocket() ? "open" : "closed";
} catch {
  stdin = "closed";
}
const home = process.env.HOME ?? "";
appendFileSync(process.env.AGY_STUB_LOG, `${JSON.stringify({
  argv,
  startedAt: Date.now(),
  cwd: process.cwd(),
  env: {
    HOME: pick("HOME"),
    AGY_CLI_DISABLE_AUTO_UPDATE: pick("AGY_CLI_DISABLE_AUTO_UPDATE"),
    AGY_CLI_FORCE_FILE_TOKEN_STORAGE: pick("AGY_CLI_FORCE_FILE_TOKEN_STORAGE"),
    GEMINI_API_KEY: pick("GEMINI_API_KEY"),
    GOOGLE_APPLICATION_CREDENTIALS: pick("GOOGLE_APPLICATION_CREDENTIALS"),
    HIVE_AGY_GEMINI_DIR: pick("HIVE_AGY_GEMINI_DIR"),
    stdin,
    tokenFile: existsSync(join(home, ".gemini/antigravity-cli/antigravity-oauth-token")) ? "present" : "absent",
  },
})}\n`);

// agy may refresh the account's Google token during any run.
if (control.rewriteToken && argv[0] !== "--version") writeFileSync(join(home, ".gemini/antigravity-cli/antigravity-oauth-token"), control.rewriteToken);

function hang() {
  writeFileSync(`${process.env.AGY_STUB_LOG}.hanging`, String(process.pid));
  return new Promise(() => setInterval(() => {}, 1_000));
}

if (argv[0] === "--version") {
  if (control.mode === "version_hang") await hang();
  process.stdout.write(`${control.version ?? "agy 1.5.22"}\n`);
  process.exit(0);
}
const usage = argv.join(" ") === "-p /usage --output-format json";
if (!usage) {
  process.stderr.write("agy stub: unexpected arguments\n");
  process.exit(64);
}
// A helper that outlives agy and holds its stdout/stderr open.
function lingeringGrandchild() {
  const helper = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: ["ignore", "inherit", "inherit"] });
  appendFileSync(`${process.env.AGY_STUB_LOG}.grandchildren`, `${helper.pid}\n`);
  helper.unref();
}

switch (control.mode) {
  case "linger_exit":
    lingeringGrandchild();
    process.stdout.write(`${JSON.stringify(control.usage)}\n`, () => process.exit(0));
    break;
  case "linger_hang":
    lingeringGrandchild();
    await hang();
    break;
  case "ok":
    process.stdout.write(`${JSON.stringify(control.usage)}\n`);
    break;
  case "empty":
    process.stdout.write(`${JSON.stringify({ status: "SUCCESS", num_turns: 0, command: { name: "usage", data: { groups: [] } } })}\n`);
    break;
  case "signed_out":
    process.stderr.write("Error: You are not signed in. Please sign in with agy. access_token=ya29.SENTINEL\n");
    process.exit(1);
    break;
  case "signed_out_json":
    process.stdout.write(`${JSON.stringify({ status: "ERROR", num_turns: 0, error: "UNAUTHENTICATED: invalid_grant refresh_token=SENTINEL" })}\n`);
    process.exit(1);
    break;
  case "malformed":
    process.stdout.write("{\"status\": \"SUCCESS\", truncated SENTINEL");
    break;
  case "fail":
    process.stderr.write("internal error SENTINEL\n");
    process.exit(3);
    break;
  case "turn":
    process.stdout.write(`${JSON.stringify({ status: "SUCCESS", num_turns: 1, result: "Here is your usage SENTINEL" })}\n`);
    break;
  case "hang":
    await hang();
    break;
  default:
    process.exit(70);
}
