/**
 * agy `/usage` limits probe. Every agy here is a fake stub executable in a
 * temp dir (fixtures/agy-usage-stub.mjs behind a shebang); the real agy is
 * never run.
 */
import { test, type TestContext } from "node:test";
import { once } from "node:events";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openCoreStore, type AccountRow, type CoreStore } from "../../core/src/index.ts";
import { AccountsService, AGY_USAGE_MIN_INTERVAL_MS } from "../src/accountsService.ts";
import { agyResetsAt, agyUsedPercent, agyVersionSupportsUsage, defaultAgyUsageProbe, parseAgyUsage, parseAgyVersion } from "../src/agyLimits.ts";
import { loadNodeConfig } from "../src/config.ts";
import type { AccountAddResult, AccountGetResult, AccountLimitsResult, AccountListResult } from "../src/protocol.ts";
import { makeDaemonDir, startDaemon, type DaemonHandle } from "./helpers.ts";

const here = dirname(fileURLToPath(import.meta.url));
const STUB = join(here, "fixtures", "agy-usage-stub.mjs");
const AGY_AUTH = ".gemini/antigravity-cli/honeybee-auth.json";
const AGY_TOKEN = ".gemini/antigravity-cli/antigravity-oauth-token";

const USAGE = {
  status: "SUCCESS",
  num_turns: 0,
  command: {
    name: "usage",
    data: {
      groups: [
        {
          name: "Gemini Models",
          buckets: [
            { id: "gemini-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 0.964, reset_time: "2026-12-08T06:13:06Z" },
            { id: "gemini-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: 0.968, reset_time: "2026-12-03T10:26:37Z" },
          ],
        },
        {
          name: "Claude and GPT models",
          buckets: [
            { id: "3p-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
            { id: "3p-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
          ],
        },
      ],
    },
  },
};

const EXPECTED_WINDOWS = [
  { key: "gemini-weekly", label: "gemini weekly", usedPercent: 3.6, resetsAt: Date.parse("2026-12-08T06:13:06Z"), windowMinutes: 10_080 },
  { key: "gemini-5h", label: "gemini 5h", usedPercent: 3.2, resetsAt: Date.parse("2026-12-03T10:26:37Z"), windowMinutes: 300 },
  { key: "3p-weekly", label: "third-party weekly", usedPercent: 0, resetsAt: null, windowMinutes: 10_080 },
  { key: "3p-5h", label: "third-party 5h", usedPercent: 0, resetsAt: null, windowMinutes: 300 },
];

interface StubCall { argv: string[]; startedAt: number; cwd: string; env: Record<string, string | null> }

/** A fake agy: a shebang script in a temp dir that runs the fixture with this node. */
function fakeAgy(dir: string): { command: string; log: string; mode: string; set: (mode: string, extra?: Record<string, unknown>) => void; calls: () => StubCall[] } {
  mkdirSync(dir, { recursive: true });
  const command = join(dir, "agy");
  const log = join(dir, "calls.jsonl");
  const mode = join(dir, "mode.json");
  writeFileSync(command, `#!${process.execPath}\nprocess.env.AGY_STUB_LOG = ${JSON.stringify(log)};\nprocess.env.AGY_STUB_MODE_FILE = ${JSON.stringify(mode)};\nimport(${JSON.stringify(STUB)});\n`);
  chmodSync(command, 0o755);
  const set = (value: string, extra: Record<string, unknown> = {}) => writeFileSync(mode, JSON.stringify({ mode: value, usage: USAGE, ...extra }));
  set("ok");
  return {
    command,
    log,
    mode,
    set,
    calls: () => existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as StubCall) : [],
  };
}

function freezeProbeClock(t: TestContext): void {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.now() });
}

async function expireAtHang<T>(t: TestContext, agy: ReturnType<typeof fakeAgy>, budgetMs: number, run: () => Promise<T>): Promise<T> {
  freezeProbeClock(t);
  const watcher = watch(dirname(agy.log));
  try {
    const pending = run();
    while (!existsSync(`${agy.log}.hanging`)) {
      const ready = await Promise.race([once(watcher, "change"), pending.then(() => null)]);
      assert.ok(ready, "the probe exited before the fixture reached its hang");
    }
    const signal = AbortSignal.timeout(4_000);
    t.mock.timers.tick(budgetMs);
    return await Promise.race([pending, once(signal, "abort").then(() => { throw signal.reason; })]);
  } finally {
    watcher.close();
    t.mock.timers.runAll();
    t.mock.timers.reset();
  }
}

function token(expiresAt: number, refresh = "agy-refresh-SENTINEL"): string {
  return JSON.stringify({ access_token: "agy-access-SENTINEL", token_type: "Bearer", refresh_token: refresh, expiry: new Date(expiresAt).toISOString() });
}

function writeHome(home: string, files: Record<string, string>): void {
  for (const [rel, raw] of Object.entries(files)) {
    mkdirSync(dirname(join(home, rel)), { recursive: true });
    writeFileSync(join(home, rel), raw, { mode: 0o600 });
  }
}

test("agy.usage.parse: Gemini buckets are the routing windows, every bucket is a display window, the epoch is no reset", () => {
  const parsed = parseAgyUsage(JSON.stringify(USAGE));
  assert.equal(parsed.readable, true);
  assert.deepEqual(parsed.fiveHour, { usedPercent: 3.2, resetsAt: Date.parse("2026-12-03T10:26:37Z"), windowMinutes: 300 });
  assert.deepEqual(parsed.weekly, { usedPercent: 3.6, resetsAt: Date.parse("2026-12-08T06:13:06Z"), windowMinutes: 10_080 });
  assert.deepEqual(parsed.displayWindows, EXPECTED_WINDOWS);
  assert.equal(parsed.fableWeekly, undefined);

  assert.equal(agyUsedPercent(1.5), 0, "a fraction above 1 clamps to nothing used");
  assert.equal(agyUsedPercent(-0.2), 100, "a negative fraction clamps to all used");
  assert.equal(agyUsedPercent(0.123456789), 87.6543);
  assert.equal(agyResetsAt("1970-01-01T00:00:00Z"), null);
  assert.equal(agyResetsAt("1969-12-31T23:59:59Z"), null);
  assert.equal(agyResetsAt("not a time"), null);
  assert.equal(agyResetsAt(1_700_000_000), null, "only an RFC 3339 string is a reset time");
  assert.equal(agyResetsAt("2026-12-03T10:26:37Z"), Date.parse("2026-12-03T10:26:37Z"));

  // Leading noise before the JSON object is tolerated.
  assert.equal(parseAgyUsage(`note: something\n${JSON.stringify(USAGE)}\n`).readable, true);
  const malformed = parseAgyUsage("{ not json");
  assert.deepEqual([malformed.readable, malformed.unreadableReason], [false, "provider_error"]);
  const empty = parseAgyUsage(JSON.stringify({ ...USAGE, command: { name: "usage", data: { groups: [] } } }));
  assert.deepEqual([empty.readable, empty.unreadableReason, empty.error], [false, "unsupported", "agy reports no quota for this account"]);
  const noBuckets = parseAgyUsage(JSON.stringify({ ...USAGE, command: { name: "usage", data: { groups: [{ name: "Gemini Models", buckets: [] }] } } }));
  assert.equal(noBuckets.unreadableReason, "unsupported");
  const noCommand = parseAgyUsage(JSON.stringify({ status: "SUCCESS", num_turns: 0, result: "hello" }));
  assert.equal(noCommand.unreadableReason, "unsupported");
  const turned = parseAgyUsage(JSON.stringify({ ...USAGE, num_turns: 1 }));
  assert.equal(turned.unreadableReason, "unsupported", "an agy that spent a turn on /usage has no usage command");
  const signedOut = parseAgyUsage(JSON.stringify({ status: "ERROR", error: "You are not signed in. Please sign in." }));
  assert.deepEqual([signedOut.unreadableReason, signedOut.error], ["auth_failed", "agy reports this account is signed out; sign in again"]);
  const prose = parseAgyUsage(JSON.stringify({ status: "ERROR", error: "Quota service unavailable. Sign in to upgrade your plan." }));
  assert.equal(prose.unreadableReason, "provider_error", "free prose mentioning sign in is not a signed-out signal");
  for (const signal of ["UNAUTHENTICATED", "invalid_grant", "You are not logged in", "Please sign in", "Sign-in required", "login required"]) {
    assert.equal(parseAgyUsage(JSON.stringify({ status: "ERROR", error: signal })).unreadableReason, "auth_failed", signal);
  }
  const failed = parseAgyUsage(JSON.stringify({ status: "ERROR", error: "backend unavailable token=SENTINEL" }));
  assert.deepEqual([failed.unreadableReason, failed.error], ["provider_error", "agy /usage did not succeed (status ERROR)"]);

  assert.deepEqual(parseAgyVersion("agy 1.5.21 (abc123)"), [1, 5, 21]);
  assert.equal(parseAgyVersion("dev build"), null);
  assert.equal(agyVersionSupportsUsage([1, 5, 21]), true);
  assert.equal(agyVersionSupportsUsage([1, 6, 0]), true);
  assert.equal(agyVersionSupportsUsage([2, 0, 0]), true);
  assert.equal(agyVersionSupportsUsage([1, 5, 20]), false);
  assert.equal(agyVersionSupportsUsage([1, 4, 99]), false);
  assert.equal(agyVersionSupportsUsage(null), false);
});

test("agy.usage.probe: the fake agy runs with the account env, the forced agy env and closed stdin; failures are typed and leak nothing", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hb-agy-usage-"));
  try {
    const agy = fakeAgy(join(dir, "bin"));
    const home = join(dir, "account-home");
    const probe = defaultAgyUsageProbe(agy.command, 3_000);
    const env = { HOME: home, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "0", AGY_CLI_DISABLE_AUTO_UPDATE: "false", GEMINI_API_KEY: "" };

    const ok = await probe(env);
    assert.equal(ok.readable, true);
    assert.deepEqual(ok.displayWindows, EXPECTED_WINDOWS);
    const calls = agy.calls();
    assert.deepEqual(calls.map((call) => call.argv), [["--version"], ["-p", "/usage", "--output-format", "json"]]);
    for (const call of calls) {
      assert.equal(call.env.HOME, home);
      assert.equal(call.env.AGY_CLI_DISABLE_AUTO_UPDATE, "true", "auto-update is always off, whatever the caller passed");
      assert.equal(call.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, "1", "file token storage is always forced");
      assert.equal(call.env.GEMINI_API_KEY, "");
      assert.equal(call.env.stdin, "closed");
    }

    await probe(env);
    assert.deepEqual(agy.calls().slice(2).map((call) => call.argv[0]), ["-p"], "an unchanged binary is asked its version once");

    const outcomes: Array<[string, string, string]> = [];
    for (const mode of ["empty", "signed_out", "signed_out_json", "malformed", "fail", "turn"]) {
      agy.set(mode);
      const result = await probe(env);
      assert.equal(result.readable, false);
      outcomes.push([mode, result.unreadableReason!, result.error!]);
      assert.doesNotMatch(JSON.stringify(result), /SENTINEL|ya29/, `${mode}: agy's output never reaches the error`);
    }
    assert.deepEqual(outcomes, [
      ["empty", "unsupported", "agy reports no quota for this account"],
      ["signed_out", "auth_failed", "agy reports this account is signed out; sign in again"],
      ["signed_out_json", "auth_failed", "agy reports this account is signed out; sign in again"],
      ["malformed", "provider_error", "agy /usage output is not JSON"],
      ["fail", "provider_error", "agy /usage probe exited with 3"],
      ["turn", "unsupported", "this agy ran /usage as a model turn; it has no usage command"],
    ]);

    agy.set("hang");
    const hung = await expireAtHang(t, agy, 800, () => defaultAgyUsageProbe(agy.command, 800)(env));
    assert.deepEqual([hung.unreadableReason, hung.error], ["timeout", "agy /usage probe timed out after 800ms"]);
    assert.equal(agy.calls().at(-1)?.argv[0], "-p");
    assert.ok(Date.now() - agy.calls().at(-1)!.startedAt < 5_000, "a hung agy is killed at the timeout");

    const slow = fakeAgy(join(dir, "slow-bin"));
    const retry = defaultAgyUsageProbe(slow.command, 800);
    slow.set("version_hang");
    const timedOut = await expireAtHang(t, slow, 800, () => retry(env));
    assert.deepEqual([timedOut.unreadableReason, timedOut.error], ["timeout", "agy --version timed out after 800ms"]);
    assert.deepEqual(slow.calls().map((call) => call.argv), [["--version"]]);
    slow.set("ok");
    freezeProbeClock(t);
    const late = retry(env);
    t.mock.timers.setTime(Date.now() + 800);
    assert.equal((await late).unreadableReason, "timeout");
    assert.deepEqual(slow.calls().map((call) => call.argv[0]), ["--version", "--version"]);
    assert.equal((await retry(env)).readable, true);
    assert.deepEqual(slow.calls().map((call) => call.argv[0]), ["--version", "--version", "-p"]);
    t.mock.timers.reset();

    // An older agy is never asked for /usage (it would spend a model turn).
    const old = fakeAgy(join(dir, "old-bin"));
    old.set("ok", { version: "agy 1.5.20" });
    const refused = await defaultAgyUsageProbe(old.command, 3_000)(env);
    assert.deepEqual([refused.unreadableReason, refused.error], ["unsupported", "agy 1.5.20 has no /usage quota command (needs 1.5.21 or newer)"]);
    assert.deepEqual(old.calls().map((call) => call.argv), [["--version"]]);

    const missing = await defaultAgyUsageProbe(join(dir, "nowhere", "agy"), 3_000)(env);
    assert.deepEqual([missing.unreadableReason, missing.error], ["provider_error", "agy is not installed on this node"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

async function gone(pids: number[]): Promise<void> {
  const deadline = Date.now() + 3_000;
  while (pids.some(alive) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  for (const pid of pids) assert.equal(alive(pid), false, `helper ${pid} was killed with agy's process group`);
}

function grandchildren(agy: ReturnType<typeof fakeAgy>): number[] {
  const path = `${agy.log}.grandchildren`;
  return existsSync(path) ? readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map(Number) : [];
}

test("agy.usage.probe: a helper agy leaves holding stdout open never keeps the run open; the whole process group dies", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hb-agy-linger-"));
  const spawned: number[] = [];
  try {
    const agy = fakeAgy(join(dir, "bin"));
    const env = { HOME: join(dir, "home") };
    const probe = defaultAgyUsageProbe(agy.command, 3_000);
    assert.equal((await probe(env)).readable, true);

    agy.set("linger_exit");
    const exited = await probe(env);
    const started = agy.calls().at(-1)!.startedAt;
    assert.equal(exited.readable, true, "agy answered and exited; its helper is not waited for");
    assert.ok(Date.now() - started < 2_500, `settled ${Date.now() - started}ms after start`);
    spawned.push(...grandchildren(agy));
    assert.equal(spawned.length, 1);
    await gone(spawned);

    agy.set("linger_hang");
    const hung = await expireAtHang(t, agy, 800, () => defaultAgyUsageProbe(agy.command, 800)(env));
    assert.equal(hung.unreadableReason, "timeout");
    assert.ok(Date.now() - agy.calls().at(-1)!.startedAt < 4_000);
    spawned.push(...grandchildren(agy).filter((pid) => !spawned.includes(pid)));
    assert.equal(spawned.length, 2);
    await gone(spawned);
  } finally {
    for (const pid of spawned) try { process.kill(pid, "SIGKILL"); } catch { /* gone */ }
    rmSync(dir, { recursive: true, force: true });
  }
});

interface Rig { dir: string; store: CoreStore; now: () => number; setNow: (t: number) => void; log: string[]; svc: AccountsService; agy: ReturnType<typeof fakeAgy>; cleanup: () => void }

function rig(limitsFetchTimeoutMs = 5_000): Rig {
  const dir = mkdtempSync(join(tmpdir(), "hb-agy-limits-"));
  const agy = fakeAgy(join(dir, "bin"));
  writeFileSync(join(dir, "config.json"), JSON.stringify({
    accounts: { vaultDir: join(dir, "vault"), homesDir: join(dir, "homes"), tmuxSocket: `hb-agy-${process.pid}-${Math.random().toString(36).slice(2, 8)}`, limitsRefreshMs: 0, limitsFetchTimeoutMs },
    agents: { agy: { command: agy.command, args: [], adapter: "agy" } },
  }));
  const cfg = loadNodeConfig(dir);
  let t = Date.parse("2026-12-03T09:00:00Z");
  const now = () => t;
  const store = openCoreStore(join(dir, "core.sqlite3"), { now, ephemeral: true });
  const log: string[] = [];
  const svc = new AccountsService({
    store, cfg, log: (op) => log.push(op), now, platform: "linux",
    keychainReader: async () => null, keychainWriter: async () => false,
    agySignInCheck: async () => { throw new Error("the limits probe never runs the sign-in check"); },
  });
  return { dir, store, now, setNow: (v) => { t = v; }, log, svc, agy, cleanup: () => { store.close(); rmSync(dir, { recursive: true, force: true }); } };
}

function addAgy(r: Rig, label: string, auth: Record<string, unknown>, opts: { home?: boolean; status?: "ok" | "auth_needed"; extra?: Record<string, string> } = {}): AccountRow {
  const id = `agy-${label}`;
  const account = r.store.createAccount({ id, harness: "agy", homePath: join(r.dir, "homes", id), label, penalty: 0, status: opts.status ?? "ok" });
  const files = { [AGY_AUTH]: JSON.stringify(auth), [AGY_TOKEN]: token(r.now() + 3_600_000), ...(opts.extra ?? {}) };
  writeHome(join(r.dir, "vault", "agy", id), files);
  if (opts.home !== false) writeHome(account.homePath, files);
  return account;
}

test("limits.agy: account.limits reads agy's /usage in the account home; throttled per account; non-quota accounts never run agy; signed out is auth_needed", async (t) => {
  freezeProbeClock(t);
  const r = rig();
  try {
    const personal = addAgy(r, "personal", { method: "oauth-personal" }, { status: "auth_needed" });
    const [row] = await r.svc.refreshLimits([personal.id]);
    assert.equal(row?.readable, true);
    assert.equal(row?.fiveHourPct, 3.2);
    assert.equal(row?.fiveHourResetsAt, Date.parse("2026-12-03T10:26:37Z"));
    assert.equal(row?.fiveHourMinutes, 300);
    assert.equal(row?.weeklyPct, 3.6);
    assert.equal(row?.weeklyResetsAt, Date.parse("2026-12-08T06:13:06Z"));
    assert.equal(row?.weeklyMinutes, 10_080);
    assert.equal(row?.fableWeeklyPct, null);
    assert.deepEqual(row?.displayWindows, EXPECTED_WINDOWS);
    assert.equal(r.store.getAccount(personal.id)?.status, "ok", "a readable agy answer is sign-in evidence");
    assert.equal(r.svc.credentialHealthOf(r.store.getAccount(personal.id)!), "verified");
    const [call] = r.agy.calls().filter((c) => c.argv[0] === "-p");
    assert.equal(call?.env.HOME, personal.homePath, "agy runs in the account home, never the person's ~/.gemini");
    assert.equal(call?.env.AGY_CLI_DISABLE_AUTO_UPDATE, "true");
    assert.equal(call?.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, "1");
    assert.equal(call?.env.GEMINI_API_KEY, "", "the daemon's Google keys are blanked");
    assert.equal(call?.env.GOOGLE_APPLICATION_CREDENTIALS, "");
    assert.equal(call?.env.HIVE_AGY_GEMINI_DIR, null);
    assert.equal(call?.env.tokenFile, "present", "agy found the account's own token under HOME");

    // Throttle: a second read within the floor returns the stored row unchanged.
    r.setNow(r.now() + 10_000);
    const runs = () => r.agy.calls().filter((c) => c.argv[0] === "-p").length;
    const [again] = await r.svc.refreshLimits([personal.id]);
    assert.equal(runs(), 1);
    assert.equal(again?.fetchedAt, row?.fetchedAt);
    // Concurrent reads share one run.
    r.setNow(r.now() + AGY_USAGE_MIN_INTERVAL_MS);
    await Promise.all([r.svc.refreshLimits([personal.id]), r.svc.refreshLimits([personal.id])]);
    assert.equal(runs(), 2);
    // New sign-in bytes run agy at once.
    r.setNow(r.now() + 1_000);
    writeHome(personal.homePath, { [AGY_TOKEN]: token(r.now() + 7_200_000) });
    const [refreshed] = await r.svc.refreshLimits([personal.id]);
    assert.equal(refreshed?.fetchedAt, r.now());
    assert.equal(runs(), 3);

    // Business / Enterprise: agy answers with no quota buckets.
    const business = addAgy(r, "business", { method: "oauth-business" });
    r.agy.set("empty");
    const [biz] = await r.svc.refreshLimits([business.id]);
    assert.deepEqual([biz?.readable, biz?.unreadableReason], [false, "unsupported"]);
    assert.equal(r.store.getAccount(business.id)?.status, "ok");

    // A transient failure keeps the last readable row.
    r.setNow(r.now() + AGY_USAGE_MIN_INTERVAL_MS);
    r.agy.set("malformed");
    const [kept] = await r.svc.refreshLimits([personal.id]);
    assert.equal(kept?.readable, true);
    assert.equal(kept?.weeklyPct, 3.6);
    const afterFailure = runs();
    r.setNow(r.now() + 5_000);
    const [held] = await r.svc.refreshLimits([personal.id]);
    assert.equal(runs(), afterFailure, "a failing agy is not run again within the floor");
    assert.equal(held?.weeklyPct, 3.6);

    // Signed out: auth_failed, and the account needs a sign-in.
    r.setNow(r.now() + AGY_USAGE_MIN_INTERVAL_MS);
    r.agy.set("signed_out");
    const [out] = await r.svc.refreshLimits([personal.id]);
    assert.deepEqual([out?.readable, out?.unreadableReason], [false, "auth_failed"]);
    assert.equal(r.store.getAccount(personal.id)?.status, "auth_needed");
    assert.match(r.store.getAccount(personal.id)?.statusReason ?? "", /signed out/);

    // Accounts with no Google quota never run agy.
    r.agy.set("ok");
    const before = r.agy.calls().length;
    const key = addAgy(r, "key", { method: "gemini-api-key", apiKey: "AIza-SENTINEL" });
    const platform = addAgy(r, "vertex", { method: "agent-platform", project: "p", location: "global" }, { extra: { ".config/gcloud/application_default_credentials.json": "{}" } });
    const vaultOnly = addAgy(r, "vault-only", { method: "oauth-personal" }, { home: false });
    const expired = addAgy(r, "expired", { method: "oauth-personal" });
    writeHome(expired.homePath, { [AGY_TOKEN]: token(r.now() - 1_000, "") });
    const rows = await r.svc.refreshLimits([key.id, platform.id, vaultOnly.id, expired.id]);
    assert.deepEqual(rows.map((x) => [x.account, x.unreadableReason]), [
      [key.id, "unsupported"],
      [platform.id, "unsupported"],
      [vaultOnly.id, "unsupported"],
      [expired.id, "auth_expired"],
    ]);
    assert.equal(rows[0]?.error, "agy reports quota only for a Google sign-in, not gemini-api-key");
    assert.equal(r.agy.calls().length, before, "agy was not run for any of them");

    assert.doesNotMatch(r.log.join("\n"), /SENTINEL|agy-access/);
    assert.ok(r.log.some((line) => line === `account.agy.usage_probe account=${personal.id} readable=true`));
  } finally {
    r.cleanup();
  }
});

test("limits.agy: a timed-out run whose helper holds agy's output open frees the account: no stuck refresh, the lease mints, the next read runs", async (t) => {
  const r = rig(2_000);
  const spawned: number[] = [];
  try {
    const account = addAgy(r, "personal", { method: "oauth-personal" });
    r.agy.set("linger_hang");
    const [row] = await expireAtHang(t, r.agy, 1_000, () => r.svc.refreshLimits([account.id]));
    const started = r.agy.calls().at(-1)!.startedAt;
    assert.equal(row?.unreadableReason, "timeout");
    assert.ok(Date.now() - started < 5_000, `settled ${Date.now() - started}ms after start`);
    assert.match(row?.error ?? "", /agy \/usage probe timed out|limits fetch timed out/);
    // The probe kills agy's group and settles within its timeout plus a bounded grace.
    const settleBy = Date.now() + 4_000;
    while (r.svc.refreshBusy(account) && Date.now() < settleBy) await new Promise((res) => setTimeout(res, 50));
    assert.equal(r.svc.refreshBusy(account), false, "the run left no in-flight read behind");
    spawned.push(...grandchildren(r.agy));
    assert.equal(spawned.length, 1);
    await gone(spawned);
    const lease = await r.svc.mintLease(account);
    assert.ok(lease.files.length > 0, "a lease mint is not refused as mid-rotation");

    r.agy.set("ok");
    r.setNow(r.now() + AGY_USAGE_MIN_INTERVAL_MS);
    freezeProbeClock(t);
    const [next] = await r.svc.refreshLimits([account.id]);
    assert.equal(next?.readable, true);
    assert.equal(next?.weeklyPct, 3.6);
  } finally {
    for (const pid of spawned) try { process.kill(pid, "SIGKILL"); } catch { /* gone */ }
    r.cleanup();
  }
});

test("limits.agy: a run that changed the token files records a new generation even when its answer is unreadable", async (t) => {
  freezeProbeClock(t);
  const r = rig();
  try {
    const account = addAgy(r, "personal", { method: "oauth-personal" });
    const before = r.svc.agyGeneration(account)?.generation;
    r.agy.set("fail", { rewriteToken: token(r.now() + 9_000_000) });
    const [row] = await r.svc.refreshLimits([account.id]);
    assert.equal(row?.readable, false);
    assert.equal(row?.error, "agy /usage probe exited with 3");
    const after = r.store.getAccount(account.id)!;
    const expected = (before ?? 0) + 1;
    assert.ok(r.log.includes(`account.agy.generation account=${account.id} generation=${expected}`));
    assert.equal(r.svc.agyGeneration(after)?.generation, expected);
  } finally {
    r.cleanup();
  }
});

test("rpc.agy.limits: account.limits and account.list carry agy's /usage windows from a fake agy", async () => {
  const bin = mkdtempSync(join(tmpdir(), "hb-agy-rpc-bin-"));
  const agy = fakeAgy(bin);
  const { dir, cleanup } = makeDaemonDir({ agents: { agy: { command: agy.command, args: [], adapter: "agy" } } });
  let daemon: DaemonHandle | null = null;
  try {
    daemon = await startDaemon(dir);
    const client = await daemon.client();
    const home = join(dir, "agy-home");
    writeHome(home, { [AGY_AUTH]: JSON.stringify({ method: "oauth-personal" }), [AGY_TOKEN]: token(Date.now() + 3_600_000) });
    const added = await client.request<AccountAddResult>("account.add", { harness: "agy", label: "personal", homePath: home, importExisting: true });
    const limits = await client.request<AccountLimitsResult>("account.limits", { id: added.account.id });
    const row = limits.limits[0]!;
    assert.equal(row.readable, true);
    assert.deepEqual([row.fiveHourPct, row.fiveHourMinutes, row.weeklyPct, row.weeklyMinutes], [3.2, 300, 3.6, 10_080]);
    assert.equal(row.fiveHourResetsAt, Date.parse("2026-12-03T10:26:37Z"));
    assert.deepEqual(row.displayWindows, EXPECTED_WINDOWS);

    const list = await client.request<AccountListResult>("account.list", { harness: "agy" });
    const listed = list.limits.find((l) => l.account === added.account.id);
    assert.deepEqual(listed?.displayWindows, EXPECTED_WINDOWS);
    assert.equal(listed?.weeklyPct, 3.6);
    const got = await client.request<AccountGetResult>("account.get", { id: added.account.id });
    assert.equal(got.limits?.fiveHourPct, 3.2);
    const usage = agy.calls().filter((c) => c.argv[0] === "-p");
    assert.ok(usage.length >= 1);
    for (const call of usage) {
      assert.equal(call.env.HOME, home);
      assert.equal(call.env.AGY_CLI_DISABLE_AUTO_UPDATE, "true");
      assert.equal(call.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, "1");
    }
    assert.doesNotMatch(daemon.output(), /SENTINEL/);
    client.close();
  } finally {
    if (daemon) await daemon.stop();
    cleanup();
    rmSync(bin, { recursive: true, force: true });
  }
});
