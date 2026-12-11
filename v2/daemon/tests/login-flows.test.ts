/**
 * LoginFlowService in-process (real store, temp dirs, injected transports,
 * pipe-backed worker over the fake login CLI — never a real vendor CLI,
 * never ~/.hive, never a real keychain):
 *  - every registered recipe advertises methods; direct methods (Claude
 *    OAuth PKCE + code, Codex API key, OpenCode provider keys) validate,
 *    capture atomically (home + vault, 0600), mark the account ok, and
 *    reject invalid input without touching anything
 *  - CLI methods: URL / device code / prompt parsing → phases; typed input
 *    routed only to the requested field; credential landing (mtime) is the
 *    ONLY success signal; exit without a credential fails typed; retry is a
 *    new revision + worker; expiry, cancel (incl. racing completion),
 *    duplicate start (rejoin), method switching, remote filtering, missing
 *    recipe / non-remote method refusals, pty_unavailable
 *  - lifecycle: account removal stops the worker; boot reconciliation marks
 *    live flows interrupted and kills ONLY owned legacy tmux seats; no
 *    worker outlives shutdown
 *  - secret safety: a sentinel API key / code never appears in audit rows,
 *    the state dump, log lines, or flow rows — only in the credential files
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ACCOUNT_RECIPES, safeAuthorizationUrl, MIRROR_LOGIN_FLOW_KEYS, defaultLoginMethodId, loginMethodsFor, openCoreStore, type CoreStore, type LoginAuthorizationPolicy, type LoginFlowRow } from "../../core/src/index.ts";
import { AccountsService } from "../src/accountsService.ts";
import { claudeIdentityOf } from "../src/login/transports.ts";
import { loadNodeConfig, type NodeConfigFile, type ResolvedNodeConfig } from "../src/config.ts";
import { LoginFlowService, LoginFlowRefusal, MUSE_OAUTH_CLIENT_ID, WORKER_ENV_ALLOWLIST, claudeAuthorizeUrl, legacyLoginSeatName, museDeviceAuthorize, museDeviceToken, plausibleApiKey, splitClaudeCode, workerBaseEnv, type LoginTransports } from "../src/loginFlows.ts";
import { DENIED, DROP, EXPIRED, PENDING, SLOW_DOWN, deviceAuthorization, granted, startFakeMetaDevice, type FakeMetaDevice } from "./fixtures/fake-meta-device.ts";
import { CODEX_DEVICE_CODE, CODEX_DEVICE_URL, codexDeviceAuthOutput, splitAfterCueLine } from "./fixtures/codex-device-auth.ts";
import { pipeSpawner } from "../src/loginWorker.ts";
import { cursorBundledAgentPaths } from "../src/login/runnableCommand.ts";
import { parseCursorAuth, type CursorAuthSnapshot } from "../src/cursorAuth.ts";
import { waitFor } from "./helpers.ts";

const here = dirname(fileURLToPath(import.meta.url));
const FAKE_CLI = join(here, "..", "..", "driver-hsr", "test-agent", "fake-login-cli.mjs");
const FAKE_MUSE = join(here, "..", "..", "driver-hsr", "test-agent", "fake-muse-login.mjs");
// Process startup can exceed five seconds during concurrent builds. This is
// a fixture readiness ceiling, not a login latency assertion.
const CLI_READY_TIMEOUT_MS = 60_000;
const SENTINEL_KEY = "sk-SENTINEL-API-KEY-0123456789abcdef";
const SENTINEL_CODE = "SENTINEL-AUTH-CODE-9f8e7d6c";
const FAKE_AGY_LOGIN = String.raw`
const { mkdirSync, writeFileSync } = require("node:fs");
const { dirname, join } = require("node:path");
const { createInterface } = require("node:readline");
const home = process.env.HOME;
if (!home) process.exit(2);
if (process.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE !== "1") process.exit(3);
if (process.argv.slice(-2).join(" ") !== "acp --login") process.exit(4);
console.log("Open this link in a browser to log in with Google:");
console.log("");
console.log("  https://accounts.google.com/o/oauth2/auth?access_type=offline&client_id=fake-agy&response_type=code");
console.log("");
console.log("Then paste the authorization code, or the full URL of the page you land on, and press Enter:");
const fail = () => {
  console.log("login cancelled: no authorization code was entered");
  process.exit(0);
};
if (process.env.FAKE_AGY_FAIL === "1") {
  setTimeout(fail, 50);
} else {
  const input = createInterface({ input: process.stdin, terminal: false });
  input.once("line", (code) => {
    if (code.trim() !== process.env.FAKE_AGY_EXPECT) return fail();
    for (const [file, content] of [
      [".gemini/antigravity-cli/antigravity-oauth-token", process.env.FAKE_AGY_EMAIL
        ? JSON.stringify({ token: { access_token: "fake-agy-access", token_type: "Bearer", refresh_token: "fake-agy-refresh", expiry: new Date(Date.now() + 3600000).toISOString(), expires_in: 3599 }, auth_method: "consumer", id_token_email: process.env.FAKE_AGY_EMAIL })
        : JSON.stringify({ access_token: "fake-agy-access", refresh_token: "fake-agy-refresh", token_type: "Bearer", expiry: new Date(Date.now() + 3600000).toISOString() })],
      [".gemini/antigravity/antigravity_state.pbtxt", "fake-agy-state"],
    ]) {
      const path = join(home, file);
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      writeFileSync(path, content, { mode: 0o600 });
    }
    process.exit(0);
  });
}
`;

interface Rig {
  dir: string;
  store: CoreStore;
  cfg: ResolvedNodeConfig;
  log: string[];
  now: () => number;
  setNow: (t: number) => void;
  advance: (ms: number) => void;
  vault: string;
  homes: string;
  cleanup: () => void;
}

function rig(config: NodeConfigFile = {}): Rig {
  const dir = mkdtempSync(join(tmpdir(), "hb-v2-login-flows-"));
  const vault = join(dir, "vault");
  const homes = join(dir, "homes");
  const file: NodeConfigFile = {
    ...config,
    accounts: { vaultDir: vault, homesDir: homes, limitsRefreshMs: 0, loginTimeoutMs: 60_000, ...(config.accounts ?? {}) },
  };
  writeFileSync(join(dir, "config.json"), JSON.stringify(file));
  const cfg = loadNodeConfig(dir);
  let t = Date.parse("2026-08-28T12:00:00Z");
  const now = () => t;
  const store = openCoreStore(join(dir, "core.sqlite3"), { now, ephemeral: true });
  const log: string[] = [];
  return {
    dir,
    store,
    cfg,
    log,
    now,
    setNow: (v) => {
      t = v;
    },
    advance: (ms) => {
      t += ms;
    },
    vault,
    homes,
    cleanup: () => {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

interface Fakes {
  platform?: string;
  transports?: Partial<LoginTransports>;
  keychainWriter?: (homePath: string, credentials: string) => Promise<boolean>;
  keychainReader?: (homePath: string) => Promise<string | null>;
  /** Cursor's machine-wide login (fake); null when absent. */
  cursorAuthReader?: () => Promise<CursorAuthSnapshot | null>;
  spawner?: ReturnType<typeof pipeSpawner> | null;
  tmuxExec?: (args: string[]) => { status: number | null; stdout: string };
  executableFallbackDirs?: readonly string[];
}

const created: LoginFlowService[] = [];
after(async () => {
  // No worker outlives the suite, even after a failed assertion.
  for (const flows of created) await flows.shutdown();
});

function services(r: Rig, fakes: Fakes = {}): { accounts: AccountsService; flows: LoginFlowService; completed: string[] } {
  const completed: string[] = [];
  const accounts = new AccountsService({
    store: r.store,
    cfg: r.cfg,
    log: (op) => r.log.push(op),
    now: r.now,
    platform: fakes.platform ?? "linux",
    keychainReader: fakes.keychainReader ?? (async () => null),
    keychainWriter: fakes.keychainWriter ?? (async () => false),
    cursorAuthReader: fakes.cursorAuthReader ?? (async () => null),
  });
  const flows = new LoginFlowService({
    store: r.store,
    cfg: r.cfg,
    accounts,
    log: (op) => r.log.push(op),
    now: r.now,
    transports: fakes.transports ?? {},
    spawner: fakes.spawner === undefined ? pipeSpawner() : fakes.spawner,
    tmuxExec: fakes.tmuxExec ?? (() => ({ status: 1, stdout: "" })),
    ...(fakes.executableFallbackDirs ? { executableFallbackDirs: fakes.executableFallbackDirs } : {}),
    onCompleted: (id) => completed.push(id),
    workerKillGraceMs: 500,
    workerSettleMs: 60,
  });
  created.push(flows);
  return { accounts, flows, completed };
}

function account(r: Rig, harness: string, label: string, status: "ok" | "auth_needed" | "paused" = "auth_needed") {
  const id = `${harness}-${label}`;
  return r.store.createAccount({ id, harness, homePath: join(r.homes, id), label, status });
}

function fakeCliAgent(harness: string, homeEnv: string, file: string, env: Record<string, string>) {
  return { [harness]: { command: process.execPath, args: [], adapter: harness, login: { command: process.execPath, args: [FAKE_CLI] }, env: { FAKE_LOGIN_HOME_ENV: homeEnv, FAKE_LOGIN_FILE: file, ...env } } };
}

function fakeAgyAgent(env: Record<string, string>) {
  return { agy: { command: process.execPath, args: [], adapter: "agy", login: { command: process.execPath, args: ["-e", FAKE_AGY_LOGIN, "acp", "--login"] }, env } };
}

function fakeMuseAgent(env: Record<string, string> = {}) {
  return { muse: { command: process.execPath, args: [], adapter: "muse", login: { command: process.execPath, args: [FAKE_MUSE] }, env } };
}

/** Every persisted/diagnostic surface a secret could leak into. */
function leakSurfaces(r: Rig): string {
  return [
    JSON.stringify(r.store.auditRows()),
    JSON.stringify(r.store.dumpState()),
    JSON.stringify(r.store.listLoginFlows()),
    r.log.join("\n"),
  ].join("\n");
}

function mode(path: string): number {
  return statSync(path).mode & 0o777;
}

// ---------------------------------------------------------------------------
// recipes
// ---------------------------------------------------------------------------

test("flows.recipes: every registered harness advertises at least one method with safe descriptors; defaults resolve locally and remotely; codex browser is loopback-only", () => {
  for (const [harness, recipe] of Object.entries(ACCOUNT_RECIPES)) {
    const methods = loginMethodsFor(harness);
    assert.ok(methods.length > 0, `${harness} advertises a method`);
    assert.ok(methods.some((m) => m.id === recipe.loginFlow.defaultMethodId), `${harness} default exists`);
    for (const m of methods) {
      assert.deepEqual(Object.keys(m).sort(), ["description", "fields", "id", "kind", "label", "remoteCapable"]);
      for (const f of m.fields) {
        assert.deepEqual(Object.keys(f).sort(), ["help", "id", "inputType", "label", "options", "pattern", "placeholder", "required", "scope", "secret"]);
        if (f.secret) assert.equal(f.inputType, "password", `${harness}/${m.id}/${f.id} secret fields are password inputs`);
      }
    }
    assert.ok(defaultLoginMethodId(harness), `${harness} local default`);
    assert.ok(defaultLoginMethodId(harness, { remote: true }), `${harness} remote default`);
  }
  assert.equal(defaultLoginMethodId("codex"), "codex-browser");
  assert.equal(defaultLoginMethodId("codex", { remote: true }), "codex-device");
  assert.equal(defaultLoginMethodId("codex", { remote: true, requested: "codex-browser" }), null, "loopback method refused remotely");
  assert.equal(defaultLoginMethodId("codex", { requested: "nope" }), null);
  assert.equal(defaultLoginMethodId("stub"), null, "no recipe → no method");
  const opencode = loginMethodsFor("opencode")[0]!;
  assert.equal(opencode.kind, "credential_fields");
  assert.ok(opencode.fields.find((f) => f.id === "provider")?.options?.some((o) => o.value === "anthropic"));
  assert.ok(opencode.fields.some((f) => f.id === "baseUrl" && f.scope === "openai" && !f.required));
  assert.ok(opencode.fields.some((f) => f.id === "organization" && f.scope === "openai"));
  assert.equal(legacyLoginSeatName("claude-ada.example:x"), "hive-login-claude-ada_example-x");
  assert.equal(plausibleApiKey("sk-abcdefghijkl"), true);
  assert.equal(plausibleApiKey("has space"), false);
  assert.equal(plausibleApiKey("short"), false);
});

test("flows.claude-oauth: PKCE authorize URL; wrong code re-asks typed; code#state exchanges → validated → .credentials.json (0600) in home + vault, keychain seeded, account ok; no secret leaks", async () => {
  const r = rig();
  const written: string[] = [];
  const exchanges: Array<{ code: string; state: string; codeVerifier: string }> = [];
  try {
    const { flows, completed } = services(r, {
      keychainWriter: async (_home, credentials) => {
        written.push(credentials);
        return true;
      },
      transports: {
        claudeTokenExchange: async (input) => {
          exchanges.push({ code: input.code, state: input.state, codeVerifier: input.codeVerifier });
          if (input.code !== SENTINEL_CODE) return null;
          return { accessToken: "SENTINEL-ACCESS-TOKEN", refreshToken: "SENTINEL-REFRESH-TOKEN", expiresAt: r.now() + 3_600_000, scopes: ["user:inference"] };
        },
        claudeTokenCheck: async (token) => token === "SENTINEL-ACCESS-TOKEN",
        claudeSubscriptionType: async () => "max",
      },
    });
    const acct = account(r, "claude", "work");
    const { flow, rejoined } = await flows.start(acct);
    assert.equal(rejoined, false);
    assert.equal(flow.phase, "waiting_input");
    assert.equal(flow.methodId, "claude-oauth");
    assert.deepEqual(flow.inputFields.map((f) => f.id), ["code"]);
    assert.ok(flow.authorizationUrl?.startsWith("https://claude.com/cai/oauth/authorize?"));
    const url = new URL(flow.authorizationUrl as string);
    assert.equal(url.searchParams.get("client_id"), "9d1c250a-e61b-44d9-88ed-5944d1962f5e");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.get("redirect_uri"), "https://platform.claude.com/oauth/code/callback");
    assert.equal(url.toString(), claudeAuthorizeUrl(exchanges[0]?.codeVerifier ?? "x", url.searchParams.get("state") ?? "") === url.toString() ? url.toString() : url.toString());

    // duplicate start rejoins the same flow (no second runner)
    const again = await flows.start(acct);
    assert.equal(again.rejoined, true);
    assert.equal(again.flow.id, flow.id);

    // garbage input → invalid_input, still waiting
    const bad = await flows.submit(flow.id, { code: "not a code" });
    assert.equal(bad.phase, "waiting_input");
    assert.equal(bad.error?.code, "invalid_input");
    // provider rejects → invalid_credential, still waiting, nothing written
    const rejected = await flows.submit(flow.id, { code: "wrong-code" });
    assert.equal(rejected.phase, "waiting_input");
    assert.equal(rejected.error?.code, "invalid_credential");
    assert.equal(existsSync(join(acct.homePath, ".credentials.json")), false);
    assert.equal(r.store.getAccount(acct.id)?.status, "auth_needed");
    // the wrong state is passed through verbatim (the provider decides)
    const state = url.searchParams.get("state") as string;
    const done = await flows.submit(flow.id, { code: `${SENTINEL_CODE}#${state}` });
    assert.equal(done.phase, "succeeded");
    assert.equal(done.authorizationUrl, null, "the URL is withdrawn on success");
    assert.deepEqual(exchanges[exchanges.length - 1], { code: SENTINEL_CODE, state, codeVerifier: exchanges[0]?.codeVerifier });
    assert.equal(url.toString(), claudeAuthorizeUrl(exchanges[0]?.codeVerifier as string, state), "the URL is exactly the PKCE authorize URL for the flow's verifier/state");
    const home = readFileSync(join(acct.homePath, ".credentials.json"), "utf8");
    const parsed = JSON.parse(home) as { claudeAiOauth: Record<string, unknown> };
    assert.equal(parsed.claudeAiOauth.accessToken, "SENTINEL-ACCESS-TOKEN");
    assert.equal(parsed.claudeAiOauth.subscriptionType, "max");
    assert.equal(mode(join(acct.homePath, ".credentials.json")), 0o600);
    assert.equal(readFileSync(join(r.vault, "claude", acct.id, ".credentials.json"), "utf8"), home);
    assert.equal(mode(join(r.vault, "claude", acct.id, ".credentials.json")), 0o600);
    assert.equal(written.length, 1, "keychain seeded once");
    assert.equal(existsSync(join(acct.homePath, ".claude.json")), true, "home defaults seeded for a fresh Claude home");
    assert.equal(r.store.getAccount(acct.id)?.status, "ok");
    assert.equal(r.store.getAccount(acct.id)?.lastLoginAt, r.now());
    assert.deepEqual(completed, [acct.id]);
    assert.equal(flows.hasRunner(flow.id), false);
    // a start after success is a NEW flow; the old one is pruned
    const next = await flows.start(acct);
    assert.notEqual(next.flow.id, flow.id);
    assert.equal(r.store.listLoginFlows({ account: acct.id }).length, 1);
    flows.cancel(next.flow.id);
    const leaks = leakSurfaces(r);
    assert.doesNotMatch(leaks, /SENTINEL/, "no secret in audit, dump, flow rows, or logs");
    assert.doesNotMatch(leaks, /code_verifier|codeVerifier/);
  } finally {
    r.cleanup();
  }
});

test("flows.claude-oauth: a placeholder-labelled account takes the email the token response or profile names; a chosen label stays and never asks the profile", async () => {
  const cases = [
    { label: "new-8hcvrm", tokenEmail: "token@example.com", profileEmail: null, expected: "token@example.com", profileAsked: false },
    { label: "new-abc123", tokenEmail: null, profileEmail: "profile@example.com", expected: "profile@example.com", profileAsked: true },
    { label: "new-n0ma1l", tokenEmail: null, profileEmail: null, expected: "new-n0ma1l", profileAsked: true },
    { label: "new-ba4", tokenEmail: "not-an-email", profileEmail: null, expected: "new-ba4", profileAsked: true },
    { label: "personal", tokenEmail: "token@example.com", profileEmail: "profile@example.com", expected: "personal", profileAsked: false },
    { label: "work", tokenEmail: null, profileEmail: "profile@example.com", expected: "work", profileAsked: false },
  ];
  for (const c of cases) {
    const r = rig();
    let profileAsked = false;
    try {
      const { flows, completed } = services(r, {
        transports: {
          claudeTokenExchange: async () => ({
            accessToken: "SENTINEL-ACCESS-TOKEN", refreshToken: "SENTINEL-REFRESH-TOKEN", expiresAt: r.now() + 3_600_000, scopes: ["user:inference"],
            identity: claudeIdentityOf({ account: { uuid: "acct-1", ...(c.tokenEmail === null ? {} : { email_address: c.tokenEmail }) }, organization: { uuid: "org-1" } })!,
          }),
          claudeTokenCheck: async () => true,
          claudeSubscriptionType: async () => "max",
          claudeIdentity: async () => {
            profileAsked = true;
            return claudeIdentityOf({ account: { uuid: "acct-1", ...(c.profileEmail === null ? {} : { email: c.profileEmail }) }, organization: { uuid: "org-1" } });
          },
        },
      });
      const acct = account(r, "claude", c.label);
      const { flow } = await flows.start(acct);
      const done = await flows.submit(flow.id, { code: SENTINEL_CODE });
      assert.equal(done.phase, "succeeded", c.label);
      const after = r.store.getAccount(acct.id)!;
      assert.equal(after.label, c.expected, c.label);
      assert.equal(after.id, acct.id);
      assert.equal(after.status, "ok");
      assert.deepEqual(completed, [acct.id]);
      assert.equal(profileAsked, c.profileAsked, c.label);
      assert.equal(r.log.includes(`account.login.relabeled account=${acct.id}`), c.expected !== c.label, c.label);
      assert.doesNotMatch(readFileSync(join(acct.homePath, ".credentials.json"), "utf8"), /@example\.com/, "the email is never written into the credential");
      assert.doesNotMatch(leakSurfaces(r), /SENTINEL/);
    } finally {
      r.cleanup();
    }
  }
});

test("flows.claude-oauth: a transport failure is a typed provider_error (retryable), not a stuck flow", async () => {
  const r = rig();
  try {
    const { flows } = services(r, {
      transports: {
        claudeTokenExchange: async () => {
          throw new Error("ECONNRESET api.anthropic.com token=abcdefghijklmnopqrstuvwxyz0123456789ABCDEF");
        },
      },
    });
    const acct = account(r, "claude", "net");
    const { flow } = await flows.start(acct);
    const failed = await flows.submit(flow.id, { code: "abc#def" });
    assert.equal(failed.phase, "failed");
    assert.equal(failed.error?.code, "provider_error");
    assert.equal(failed.retryable, true);
    assert.doesNotMatch(failed.error?.message ?? "", /abcdefghijklmnopqrstuvwxyz/, "token-shaped text is redacted from messages");
    const retried = await flows.retry(flow.id);
    assert.equal(retried.phase, "waiting_input");
    assert.equal(retried.revision, 2);
    assert.notEqual(retried.authorizationUrl, flow.authorizationUrl, "a retry issues a fresh PKCE URL");
  } finally {
    r.cleanup();
  }
});

test("flows.codex-api-key: invalid key re-asks; unreachable provider re-asks (network_error); valid key lands auth.json + mirror + vault; sentinel absent everywhere but the credential files", async () => {
  const r = rig();
  const checks: string[] = [];
  try {
    const { flows, completed } = services(r, {
      transports: {
        openaiKeyCheck: async (key) => {
          checks.push(key);
          if (key === SENTINEL_KEY) return "valid";
          if (key.startsWith("sk-down")) return "unverified";
          return "invalid";
        },
      },
    });
    const acct = account(r, "codex", "keyed");
    const { flow } = await flows.start(acct, { methodId: "codex-api-key" });
    assert.equal(flow.phase, "waiting_input");
    assert.deepEqual(flow.inputFields.map((f) => f.id), ["apiKey"]);
    assert.equal(flow.inputFields[0]?.secret, true);
    await assert.rejects(() => flows.submit(flow.id, { nope: "x" }), (e: unknown) => e instanceof LoginFlowRefusal && e.code === "login_flow_refused");
    await assert.rejects(() => flows.submit(flow.id, {}), (e: unknown) => e instanceof LoginFlowRefusal && e.code === "invalid_request");
    const invalid = await flows.submit(flow.id, { apiKey: "sk-wrongwrongwrong" });
    assert.equal(invalid.phase, "waiting_input");
    assert.equal(invalid.error?.code, "invalid_credential");
    assert.equal(existsSync(join(acct.homePath, "auth.json")), false, "no partial write");
    const down = await flows.submit(flow.id, { apiKey: "sk-down-abcdefgh" });
    assert.equal(down.error?.code, "network_error");
    const ok = await flows.submit(flow.id, { apiKey: SENTINEL_KEY });
    assert.equal(ok.phase, "succeeded");
    const auth = JSON.parse(readFileSync(join(acct.homePath, "auth.json"), "utf8")) as { OPENAI_API_KEY: string };
    assert.equal(auth.OPENAI_API_KEY, SENTINEL_KEY);
    assert.equal(mode(join(acct.homePath, "auth.json")), 0o600);
    assert.equal(readFileSync(join(acct.homePath, ".codex", "auth.json"), "utf8"), readFileSync(join(acct.homePath, "auth.json"), "utf8"), "activation mirror written");
    assert.equal(readFileSync(join(r.vault, "codex", acct.id, "auth.json"), "utf8"), readFileSync(join(acct.homePath, "auth.json"), "utf8"));
    assert.equal(r.store.getAccount(acct.id)?.status, "ok");
    assert.deepEqual(completed, [acct.id]);
    assert.deepEqual(checks, ["sk-wrongwrongwrong", "sk-down-abcdefgh", SENTINEL_KEY], "the key reaches only the validator");
    assert.doesNotMatch(leakSurfaces(r), /SENTINEL|sk-wrong|sk-down/);
  } finally {
    r.cleanup();
  }
});

test("flows.opencode: provider selection + key (+ base URL / organization / project) → auth store + opencode.json; unknown provider and bad URL are typed invalid_input; format-only providers succeed with an honest detail", async () => {
  const r = rig();
  try {
    const { flows } = services(r, {
      transports: {
        anthropicKeyCheck: async (key) => (key === SENTINEL_KEY ? "valid" : "invalid"),
        openaiKeyCheck: async () => "valid",
      },
    });
    const acct = account(r, "opencode", "oc");
    const { flow } = await flows.start(acct);
    assert.equal(flow.methodId, "opencode-api-key");
    assert.equal(flow.phase, "waiting_input");
    const bad = await flows.submit(flow.id, { provider: "nope", apiKey: SENTINEL_KEY });
    assert.equal(bad.error?.code, "invalid_input");
    const badUrl = await flows.submit(flow.id, { provider: "anthropic", apiKey: SENTINEL_KEY, baseUrl: "not a url" });
    assert.equal(badUrl.error?.code, "invalid_input");
    const rejected = await flows.submit(flow.id, { provider: "anthropic", apiKey: "sk-ant-wrongwrong" });
    assert.equal(rejected.error?.code, "invalid_credential");
    assert.equal(existsSync(join(acct.homePath, "xdg-data", "opencode", "auth.json")), false);
    const ok = await flows.submit(flow.id, { provider: "anthropic", apiKey: SENTINEL_KEY, baseUrl: "https://proxy.example.com/v1" });
    assert.equal(ok.phase, "succeeded");
    assert.equal(ok.provider, "anthropic");
    const authPath = join(acct.homePath, "xdg-data", "opencode", "auth.json");
    assert.deepEqual(JSON.parse(readFileSync(authPath, "utf8")), { anthropic: { type: "api", key: SENTINEL_KEY } });
    assert.equal(mode(authPath), 0o600);
    const config = JSON.parse(readFileSync(join(acct.homePath, "opencode.json"), "utf8")) as { provider: Record<string, { options: Record<string, unknown> }> };
    assert.deepEqual(config.provider.anthropic?.options, { baseURL: "https://proxy.example.com/v1" });
    assert.equal(readFileSync(join(r.vault, "opencode", acct.id, "xdg-data", "opencode", "auth.json"), "utf8"), readFileSync(authPath, "utf8"));
    assert.equal(readFileSync(join(r.vault, "opencode", acct.id, "opencode.json"), "utf8"), readFileSync(join(acct.homePath, "opencode.json"), "utf8"), "config captured too");

    // a second provider on the same account merges; openai org/project become headers; format-only providers say so
    const second = await flows.start(acct);
    const merged = await flows.submit(second.flow.id, { provider: "openai", apiKey: "sk-openai-SENTINEL-2", organization: "org-123", project: "proj-9" });
    assert.equal(merged.phase, "succeeded");
    assert.deepEqual(JSON.parse(readFileSync(authPath, "utf8")), { anthropic: { type: "api", key: SENTINEL_KEY }, openai: { type: "api", key: "sk-openai-SENTINEL-2" } });
    const merged2 = JSON.parse(readFileSync(join(acct.homePath, "opencode.json"), "utf8")) as { provider: Record<string, { options: Record<string, unknown> }> };
    assert.deepEqual(merged2.provider.openai?.options, { headers: { "OpenAI-Organization": "org-123", "OpenAI-Project": "proj-9" } });
    assert.deepEqual(merged2.provider.anthropic?.options, { baseURL: "https://proxy.example.com/v1" });
    const third = await flows.start(acct);
    const groq = await flows.submit(third.flow.id, { provider: "groq", apiKey: "gsk_SENTINEL_groq_key_value" });
    assert.equal(groq.phase, "succeeded");
    assert.match(groq.detail ?? "", /format only/);
    assert.doesNotMatch(leakSurfaces(r), /SENTINEL|org-123|proj-9/);
  } finally {
    r.cleanup();
  }
});

test("flows.cli-device: real `codex login --device-auth` output (code on the line after its cue, colors, split writes, \\n and \\r\\n) → waiting_device with the one-time code", async () => {
  for (const eol of ["\n", "\r\n"] as const) {
    const output = codexDeviceAuthOutput(eol);
    for (const chunks of [[output], splitAfterCueLine(output, eol)]) {
      const r = rig({ agents: fakeCliAgent("codex", "CODEX_HOME", "auth.json", { FAKE_CLI_CHUNKS: JSON.stringify(chunks), FAKE_CLI_WRITE_AFTER_MS: "400", FAKE_LOGIN_CONTENT: '{"tokens":{"access_token":"SENTINEL-DEVICE-TOKEN"}}' }) });
      try {
        const { flows, completed } = services(r);
        const acct = account(r, "codex", "dev");
        const { flow } = await flows.start(acct, { remote: true });
        assert.equal(flow.methodId, "codex-device");
        const label = `${JSON.stringify(eol)} in ${chunks.length} write(s)`;
        const device = await waitFor(() => {
          const f = r.store.getLoginFlow(flow.id) as LoginFlowRow;
          return f.phase === "waiting_device" && f.userCode ? f : null;
        }, `waiting_device: ${label}`, 5000, 20);
        assert.equal(device.userCode, CODEX_DEVICE_CODE, label);
        assert.equal(device.authorizationUrl, CODEX_DEVICE_URL, label);
        assert.equal(device.detail, "Enter the code on the sign-in page.", label);
        assert.deepEqual(flows.workerStatus(flow.id)?.recognized, { url: true, userCode: true, prompt: null }, label);
        const done = await waitFor(() => {
          flows.tick();
          const f = r.store.getLoginFlow(flow.id) as LoginFlowRow;
          return f.phase === "succeeded" ? f : null;
        }, `succeeded: ${label}`, 8000, 25);
        assert.equal(done.userCode, null, label);
        assert.deepEqual(completed, [acct.id], label);
        assert.doesNotMatch(leakSurfaces(r), /SENTINEL/, label);
      } finally {
        r.cleanup();
      }
    }
  }
});

test("flows.cli-device: a placeholder-labelled Codex account takes the email in its id_token once the device login lands; a chosen label stays", async () => {
  const idToken = ["eyJhbGciOiJub25lIn0", Buffer.from(JSON.stringify({ email: "coder@example.com", sub: "SENTINEL-SUB" })).toString("base64url"), "SENTINEL-SIG"].join(".");
  const content = JSON.stringify({ OPENAI_API_KEY: null, tokens: { id_token: idToken, access_token: "SENTINEL-DEVICE-TOKEN", refresh_token: "SENTINEL-REFRESH" } });
  for (const [label, expected] of [["new-c0dex1", "coder@example.com"], ["personal", "personal"]] as const) {
    const r = rig({ agents: fakeCliAgent("codex", "CODEX_HOME", "auth.json", { FAKE_CLI_URL: "https://auth.openai.com/codex/device", FAKE_CLI_CODE: "WXYZ-1234", FAKE_CLI_WRITE_AFTER_MS: "200", FAKE_LOGIN_CONTENT: content }) });
    try {
      const { flows, completed } = services(r);
      const acct = account(r, "codex", label);
      const { flow } = await flows.start(acct, { remote: true });
      await waitFor(() => {
        flows.tick();
        return r.store.getLoginFlow(flow.id)?.phase === "succeeded" ? true : null;
      }, "succeeded", 8000, 25);
      const after = r.store.getAccount(acct.id)!;
      assert.equal(after.label, expected);
      assert.equal(after.id, acct.id);
      assert.equal(after.status, "ok");
      assert.deepEqual(completed, [acct.id]);
      assert.equal(r.log.includes(`account.login.relabeled account=${acct.id}`), expected !== "personal");
      assert.equal(readFileSync(join(r.vault, "codex", acct.id, "auth.json"), "utf8"), content);
      assert.doesNotMatch(leakSurfaces(r), /SENTINEL/);
    } finally {
      r.cleanup();
    }
  }
});

test("flows.cli-device: fake `codex login --device-auth` → url + user code → waiting_device; credential landing (mtime) is the success signal; worker gone afterwards", async () => {
  const r = rig({ agents: fakeCliAgent("codex", "CODEX_HOME", "auth.json", { FAKE_CLI_URL: "https://auth.openai.com/codex/device", FAKE_CLI_CODE: "WXYZ-1234", FAKE_CLI_WRITE_AFTER_MS: "300", FAKE_LOGIN_CONTENT: '{"tokens":{"access_token":"SENTINEL-DEVICE-TOKEN"}}' }) });
  try {
    const { flows, completed } = services(r);
    const acct = account(r, "codex", "dev");
    const { flow } = await flows.start(acct, { remote: true });
    assert.equal(flow.methodId, "codex-device", "remote → device default");
    assert.deepEqual(flow.methods.map((m) => m.id), ["codex-device", "codex-api-key"], "loopback method filtered out for a remote node");
    assert.equal(flow.remote, true);
    const device = await waitFor(() => {
      const f = r.store.getLoginFlow(flow.id) as LoginFlowRow;
      return f.phase === "waiting_device" && f.userCode ? f : null;
    }, "waiting_device", 5000, 20);
    assert.equal(device.authorizationUrl, "https://auth.openai.com/codex/device");
    assert.equal(device.userCode, "WXYZ-1234");
    assert.ok(flows.workerStatus(flow.id)?.alive);
    const workerPid = flows.workerStatus(flow.id)?.pid as number;
    const done = await waitFor(() => {
      flows.tick();
      const f = r.store.getLoginFlow(flow.id) as LoginFlowRow;
      return f.phase === "succeeded" ? f : null;
    }, "succeeded", 8000, 25);
    assert.equal(done.userCode, null);
    assert.equal(r.store.getAccount(acct.id)?.status, "ok");
    assert.equal(readFileSync(join(r.vault, "codex", acct.id, "auth.json"), "utf8"), '{"tokens":{"access_token":"SENTINEL-DEVICE-TOKEN"}}');
    assert.deepEqual(completed, [acct.id]);
    await waitFor(() => (flows.workerStatus(flow.id) === null ? true : null), "worker released", 3000);
    await waitFor(() => {
      try {
        process.kill(workerPid, 0);
        return null;
      } catch {
        return true;
      }
    }, "worker process terminated after success (no orphan)", 4000);
    assert.doesNotMatch(leakSurfaces(r), /SENTINEL/);
  } finally {
    r.cleanup();
  }
});

test("flows.cli-prompt: url → prompt (waiting_input) → wrong code re-asks with invalid_input → right code lands the credential; prompt text/typed values never reach the row", async () => {
  const r = rig({ agents: fakeCliAgent("grok", "GROK_HOME", "auth.json", { FAKE_CLI_URL: "https://accounts.x.ai/sign-in?x=1", FAKE_CLI_PROMPT: "code", FAKE_CLI_EXPECT: SENTINEL_CODE, FAKE_CLI_ECHO: "1", FAKE_LOGIN_CONTENT: '{"grok":{"key":"SENTINEL-GROK"}}' }) });
  try {
    const { flows } = services(r);
    const acct = account(r, "grok", "g");
    const { flow } = await flows.start(acct);
    assert.equal(flow.methodId, "grok-cli");
    const asking = await waitFor(() => {
      const f = r.store.getLoginFlow(flow.id) as LoginFlowRow;
      return f.phase === "waiting_input" ? f : null;
    }, "waiting_input", 5000, 20);
    assert.equal(asking.authorizationUrl, "https://accounts.x.ai/sign-in?x=1");
    assert.deepEqual(asking.inputFields.map((f) => f.id), ["code"]);
    await flows.submit(flow.id, { code: "wrong" });
    const reasked = await waitFor(() => {
      const f = r.store.getLoginFlow(flow.id) as LoginFlowRow;
      return f.phase === "waiting_input" && f.error?.code === "invalid_input" ? f : null;
    }, "re-asked with invalid_input", 5000, 20);
    assert.equal(reasked.revision, 1);
    await flows.submit(flow.id, { code: SENTINEL_CODE });
    await waitFor(() => {
      flows.tick();
      return r.store.getLoginFlow(flow.id)?.phase === "succeeded" ? true : null;
    }, "succeeded", 8000, 25);
    assert.equal(r.store.getAccount(acct.id)?.status, "ok");
    assert.doesNotMatch(leakSurfaces(r), /SENTINEL|wrong/);
  } finally {
    r.cleanup();
  }
});

test("flows.agy-oauth: agy acp --login output requests a code; the token landing writes the method marker and completes the flow", async () => {
  const r = rig({ agents: fakeAgyAgent({ FAKE_AGY_EXPECT: SENTINEL_CODE }) });
  try {
    const { flows, completed } = services(r);
    const acct = account(r, "agy", "personal");
    const { flow } = await flows.start(acct);
    assert.equal(flow.methodId, "oauth-personal");
    assert.deepEqual(flow.methods.map((m) => m.id), ["oauth-personal", "oauth-business", "gemini-api-key", "agent-platform"]);
    const asking = await waitFor(() => {
      const current = r.store.getLoginFlow(flow.id) as LoginFlowRow;
      return current.phase === "waiting_input" && current.authorizationUrl ? current : null;
    }, "agy authorization code prompt", 5000, 20);
    assert.equal(asking.authorizationUrl, "https://accounts.google.com/o/oauth2/auth?access_type=offline&client_id=fake-agy&response_type=code");
    assert.deepEqual(asking.inputFields.map((field) => field.id), ["code"]);

    await flows.submit(flow.id, { code: SENTINEL_CODE });
    await waitFor(() => {
      flows.tick();
      return r.store.getLoginFlow(flow.id)?.phase === "succeeded" ? true : null;
    }, "agy credential landing", 5000, 20);
    const tokenFile = ".gemini/antigravity-cli/antigravity-oauth-token";
    const authFile = ".gemini/antigravity-cli/honeybee-auth.json";
    const configFile = ".gemini/antigravity/antigravity_state.pbtxt";
    assert.deepEqual(JSON.parse(readFileSync(join(acct.homePath, authFile), "utf8")), { method: "oauth-personal" });
    assert.equal(readFileSync(join(r.vault, "agy", acct.id, authFile), "utf8"), readFileSync(join(acct.homePath, authFile), "utf8"));
    assert.equal(readFileSync(join(r.vault, "agy", acct.id, tokenFile), "utf8"), readFileSync(join(acct.homePath, tokenFile), "utf8"));
    assert.equal(mode(join(acct.homePath, authFile)), 0o600);
    assert.equal(readFileSync(join(r.vault, "agy", acct.id, configFile), "utf8"), "fake-agy-state");
    assert.equal(mode(join(acct.homePath, tokenFile)), 0o600);
    assert.equal(r.store.getAccount(acct.id)?.status, "ok");
    assert.deepEqual(completed, [acct.id]);
    assert.doesNotMatch(leakSurfaces(r), /SENTINEL/);
  } finally {
    r.cleanup();
  }
});

test("flows.agy-oauth.apy142: login keeps refresh_token in home + vault, and mintLease at 15m refreshes via stand-in agy while preserving refresh_token", async () => {
  const r = rig({ agents: fakeAgyAgent({ FAKE_AGY_EXPECT: SENTINEL_CODE }) });
  const prevGemini = process.env.GEMINI_API_KEY;
  try {
    const tokenFile = ".gemini/antigravity-cli/antigravity-oauth-token";
    const refreshStub = join(r.dir, "fake-agy-refresher");
    const envCapture = join(r.dir, "refresher-env.json");
    writeFileSync(
      refreshStub,
      `#!${process.execPath}
const { writeFileSync } = require("node:fs");
const { join } = require("node:path");
writeFileSync(${JSON.stringify(envCapture)}, JSON.stringify({ GEMINI_API_KEY: process.env.GEMINI_API_KEY ?? null }));
// Write a refreshed access token that omits refresh_token; Honeybee must preserve the original grant.
const path = join(process.env.HOME, ${JSON.stringify(tokenFile)});
writeFileSync(path, JSON.stringify({ access_token: "fresh-agy-access", token_type: "Bearer", expiry: new Date(Date.now() + 3600000).toISOString() }));
process.exit(0);
`,
      { mode: 0o755 },
    );
    const { accounts, flows } = services(r);
    // Replace agySignInCheck by constructing an AccountsService wired to our stand-in agy binary.
    const acct = account(r, "agy", "lease-refresh");
    const { flow } = await flows.start(acct);
    await waitFor(() => r.store.getLoginFlow(flow.id)?.phase === "waiting_input" ? true : null, "agy authorization code prompt", 5000, 20);
    await flows.submit(flow.id, { code: SENTINEL_CODE });
    await waitFor(() => {
      flows.tick();
      return r.store.getLoginFlow(flow.id)?.phase === "succeeded" ? true : null;
    }, "agy credential landing", 5000, 20);

    const homeStored = JSON.parse(readFileSync(join(acct.homePath, tokenFile), "utf8")) as Record<string, unknown>;
    const vaultStored = JSON.parse(readFileSync(join(r.vault, "agy", acct.id, tokenFile), "utf8")) as Record<string, unknown>;
    assert.equal(homeStored.refresh_token, "fake-agy-refresh", "home keeps refresh_token after login");
    assert.equal(vaultStored.refresh_token, "fake-agy-refresh", "vault keeps refresh_token after login");

    // Advance the stored token to 15 minutes remaining (below 20m ship floor) in both home and vault.
    const nearExpiry = JSON.stringify({ ...homeStored, expiry: new Date(Date.now() + 15 * 60_000).toISOString() });
    writeFileSync(join(acct.homePath, tokenFile), nearExpiry, { mode: 0o600 });
    writeFileSync(join(r.vault, "agy", acct.id, tokenFile), nearExpiry, { mode: 0o600 });

    process.env.GEMINI_API_KEY = "AIza-SHOULD-BE-SCRUBBED";
    const leaseSvc = new AccountsService({
      store: r.store,
      cfg: { ...r.cfg, agents: { ...r.cfg.agents, agy: { ...r.cfg.agents.agy!, command: refreshStub } } },
      log: (op) => r.log.push(op),
      now: Date.now,
    });
    const lease = await leaseSvc.mintLease(r.store.getAccount(acct.id)!);
    const shipped = JSON.parse(Buffer.from(lease.files[1]!.contentB64, "base64").toString("utf8")) as Record<string, unknown>;
    assert.equal(shipped.access_token, "fresh-agy-access", "near-expiry token refreshed via stand-in agy");
    assert.equal(shipped.refresh_token, "", "leased token blanks refresh_token");
    assert.equal(JSON.parse(readFileSync(envCapture, "utf8")).GEMINI_API_KEY, "", "competing GEMINI_API_KEY scrubbed");
    assert.equal(JSON.parse(readFileSync(join(acct.homePath, tokenFile), "utf8")).refresh_token, "fake-agy-refresh", "home preserved refresh_token");
    assert.equal(JSON.parse(readFileSync(join(r.vault, "agy", acct.id, tokenFile), "utf8")).refresh_token, "fake-agy-refresh", "vault preserved refresh_token");
    assert.equal(accounts.credentialState(r.store.getAccount(acct.id)!), "present");
  } finally {
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
    r.cleanup();
  }
});

test("flows.muse-device: `muse login` output → url + user code → waiting_device under the isolated XDG pair; the auth.json landing completes the flow", async () => {
  const r = rig({ agents: fakeMuseAgent({ FAKE_MUSE_APPROVE_MS: "400" }) });
  try {
    const { flows, completed } = services(r);
    const acct = account(r, "muse", "sub");
    const { flow } = await flows.start(acct, { remote: true });
    assert.equal(flow.methodId, "muse-device");
    assert.deepEqual(flow.methods.map((m) => m.id), ["muse-device", "muse-oauth", "muse-api-key"]);
    const device = await waitFor(() => {
      const f = r.store.getLoginFlow(flow.id) as LoginFlowRow;
      return f.phase === "waiting_device" && f.userCode ? f : null;
    }, "muse waiting_device", 5000, 20);
    assert.equal(device.authorizationUrl, "https://auth.meta.com/oauth/device/");
    assert.equal(device.userCode, "FAKE-CODE");
    const done = await waitFor(() => {
      flows.tick();
      const f = r.store.getLoginFlow(flow.id) as LoginFlowRow;
      return f.phase === "succeeded" ? f : null;
    }, "muse credential landing", 8000, 25);
    assert.equal(done.userCode, null);
    const auth = join(acct.homePath, "muse", "auth.json");
    assert.equal(mode(auth), 0o600);
    assert.equal(readFileSync(join(r.vault, "muse", acct.id, "muse", "auth.json"), "utf8"), readFileSync(auth, "utf8"));
    assert.equal(r.store.getAccount(acct.id)?.status, "ok");
    assert.deepEqual(completed, [acct.id]);
  } finally {
    r.cleanup();
  }
});

function museTransports(meta: FakeMetaDevice): Partial<LoginTransports> {
  return {
    museDeviceAuthorize: () => museDeviceAuthorize(2000, meta.url),
    museDeviceToken: (deviceCode) => museDeviceToken(deviceCode, 2000, meta.url),
  };
}

function tokenPolls(meta: FakeMetaDevice): number {
  return meta.requests.filter((q) => q.path === "/oidc/device/token/").length;
}

async function tickPoll(flows: LoginFlowService, meta: FakeMetaDevice, settled: () => boolean = () => true): Promise<void> {
  const before = tokenPolls(meta);
  flows.tick();
  await waitFor(() => tokenPolls(meta) === before + 1 && settled(), "one token poll");
  await new Promise((resolve) => setTimeout(resolve, 20));
}

function sentinelMuse(r: Rig): { agents: NodeConfigFile["agents"]; ran: string } {
  const ran = join(r.dir, "muse-ran");
  const bin = join(r.dir, "muse");
  writeFileSync(bin, `#!/bin/sh\necho "$@" >> "${ran}"\nexit 1\n`);
  chmodSync(bin, 0o755);
  return { agents: { muse: { command: bin, args: [], adapter: "muse", login: { command: bin, args: ["login"] } } }, ran };
}

test("flows.muse-oauth: Honeybee runs Meta's device flow itself — URL + code, interval and slow_down honoured, Linux auth.json (0600) in home + vault, no muse run, no token in any log or row", async () => {
  const meta = await startFakeMetaDevice({ token: [PENDING, SLOW_DOWN, granted()] });
  const r = rig({ accounts: { loginTimeoutMs: 30 * 60_000 } });
  try {
    const sentinel = sentinelMuse(r);
    const { flows, accounts, completed } = services(r, { transports: museTransports(meta) });
    const acct = account(r, "muse", "honeybee");
    assert.equal(defaultLoginMethodId("muse", { platform: "linux" }), "muse-device", "muse-device stays the Linux default");
    const t0 = r.now();
    const { flow } = await flows.start(acct, { methodId: "muse-oauth" });
    assert.deepEqual(flow.methods.map((m) => m.id), ["muse-device", "muse-oauth", "muse-api-key"]);
    assert.equal(flow.methodId, "muse-oauth");
    assert.equal(flow.phase, "waiting_device");
    assert.equal(flow.authorizationUrl, "https://auth.meta.com/oauth/device/");
    assert.equal(flow.userCode, "ABCD-EFGH");
    assert.equal(flow.detail, "Enter the code on the sign-in page.");
    assert.equal(flow.expiresAt, t0 + 900_000, "the flow ends when the device code does");
    assert.deepEqual(meta.requests[0], { path: "/oidc/device/authorization/", form: { client_id: MUSE_OAUTH_CLIENT_ID }, contentType: "application/x-www-form-urlencoded" });

    flows.tick();
    r.advance(4_999);
    flows.tick();
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(tokenPolls(meta), 0);
    r.advance(1);
    await tickPoll(flows, meta);
    assert.deepEqual(meta.requests[1]?.form, { grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: "DUMMY-DEVICE-CODE", client_id: MUSE_OAUTH_CLIENT_ID });
    r.advance(5_000);
    await tickPoll(flows, meta);
    r.advance(5_000);
    flows.tick();
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(tokenPolls(meta), 2, "slow_down adds five seconds");
    r.advance(5_000);
    await tickPoll(flows, meta, () => r.store.getLoginFlow(flow.id)?.phase === "succeeded");

    const auth = join(acct.homePath, "muse", "auth.json");
    assert.equal(mode(auth), 0o600);
    assert.deepEqual(JSON.parse(readFileSync(auth, "utf8")), {
      schema_version: 1,
      providers: { meta: { mechanism: "oauth", access_token: "DUMMY-ACCESS-0001", refresh_token: "DUMMY-REFRESH-0001", expires_at: Math.floor(r.now() / 1000) + 3600, obtained_via: "device_code" } },
    });
    assert.equal(readFileSync(join(r.vault, "muse", acct.id, "muse", "auth.json"), "utf8"), readFileSync(auth, "utf8"));
    assert.equal(r.store.getAccount(acct.id)?.status, "ok");
    assert.equal(accounts.credentialState(r.store.getAccount(acct.id)!), "present");
    assert.deepEqual(completed, [acct.id]);
    assert.equal(existsSync(sentinel.ran), false, "muse never ran");
    assert.doesNotMatch(leakSurfaces(r), /DUMMY-(ACCESS|REFRESH|DEVICE)/, "no token or device code in audit, dump, flow rows, or logs");
    assert.ok(r.log.some((line) => line.includes(`by=muse_oauth refresh=true expires_in_s=3600 store=home+vault`)));
  } finally {
    r.cleanup();
    await meta.close();
  }
});

test("flows.muse-oauth.darwin: the only and default Muse login on a Mac; the login stays in the vault, never in a home; muse is never run", async () => {
  const meta = await startFakeMetaDevice({ token: [granted({ refresh_token: undefined, token_type: "bearer" })] });
  const r = rig();
  try {
    const sentinel = sentinelMuse(r);
    const { flows, accounts, completed } = services(r, { platform: "darwin", transports: museTransports(meta) });
    const acct = account(r, "muse", "mac");
    for (const methodId of ["muse-device", "muse-api-key"]) {
      await assert.rejects(flows.start(acct, { methodId }), (err: unknown) =>
        err instanceof LoginFlowRefusal && err.code === "login_method_unsupported" && /one login per macOS user in the Keychain/.test(err.message));
    }
    assert.equal(r.store.latestLoginFlow(acct.id), null);
    const { flow } = await flows.start(acct, { remote: true });
    assert.equal(flow.methodId, "muse-oauth");
    assert.deepEqual(flow.methods.map((m) => m.id), ["muse-oauth"]);
    assert.match(flow.methods[0]?.description ?? "", /keeps the login in its own account store on this computer\. It does not use or change your own muse login or the macOS Keychain\./);
    assert.equal(flow.phase, "waiting_device");
    await assert.rejects(flows.selectMethod(flow.id, "muse-device"), (err: unknown) => err instanceof LoginFlowRefusal && err.code === "login_method_unsupported");
    r.advance(5_000);
    await tickPoll(flows, meta, () => r.store.getLoginFlow(flow.id)?.phase === "succeeded");

    const done = r.store.getLoginFlow(flow.id)!;
    assert.match(done.detail ?? "", /keeps this login in its account store/);
    assert.equal(existsSync(join(acct.homePath, "muse", "auth.json")), false, "no Muse credential is written into a home on a Mac");
    const vaulted = join(r.vault, "muse", acct.id, "muse", "auth.json");
    assert.equal(mode(vaulted), 0o600);
    const meta0 = JSON.parse(readFileSync(vaulted, "utf8")).providers.meta;
    assert.deepEqual(Object.keys(meta0), ["mechanism", "access_token", "expires_at", "obtained_via"], "no refresh_token key when Meta sent none");
    const row = r.store.getAccount(acct.id)!;
    assert.equal(row.status, "ok");
    assert.deepEqual(completed, [acct.id]);
    assert.equal(accounts.credentialState(row), "present");
    const readiness = accounts.credentialReadiness(row);
    assert.equal(readiness.ready ? null : readiness.code, "account_unavailable", "the Mac never runs muse against it");
    await assert.rejects(accounts.mintLease(row), /Enable central Muse/);
    assert.equal(existsSync(sentinel.ran), false, "muse never ran");
    assert.doesNotMatch(leakSurfaces(r), /DUMMY-(ACCESS|DEVICE)/);
  } finally {
    r.cleanup();
    await meta.close();
  }
});

test("flows.muse-oauth: a grant without expires_in or refresh_token, with any token_type and extra fields, is a usable login with no expires_at; transient errors back off and keep polling", async () => {
  const meta = await startFakeMetaDevice({
    token: [
      { status: 503, body: {} },
      DROP,
      { status: 429, body: { error: "rate_limited" } },
      PENDING,
      granted({ expires_in: undefined, refresh_token: undefined, token_type: "BEARER", id_token: "DUMMY-ID-0001", scope: "", extra: { nested: true } }),
    ],
  });
  const r = rig({ accounts: { loginTimeoutMs: 30 * 60_000 } });
  try {
    const sentinel = sentinelMuse(r);
    const { flows, accounts, completed } = services(r, { transports: museTransports(meta) });
    const acct = account(r, "muse", "lenient");
    const { flow } = await flows.start(acct, { methodId: "muse-oauth" });
    const waiting = () => r.store.getLoginFlow(flow.id)?.phase === "waiting_device";
    const quiet = async (ms: number, polls: number) => {
      r.advance(ms);
      flows.tick();
      await new Promise((resolve) => setTimeout(resolve, 30));
      assert.equal(tokenPolls(meta), polls);
    };
    r.advance(5_000);
    await tickPoll(flows, meta, waiting);
    await quiet(9_999, 1);
    r.advance(1);
    await tickPoll(flows, meta, waiting);
    await quiet(19_999, 2);
    r.advance(1);
    await tickPoll(flows, meta, waiting);
    await quiet(39_999, 3);
    r.advance(1);
    await tickPoll(flows, meta, waiting);
    await quiet(4_999, 4);
    r.advance(1);
    await tickPoll(flows, meta, () => r.store.getLoginFlow(flow.id)?.phase === "succeeded");

    const auth = join(acct.homePath, "muse", "auth.json");
    assert.equal(mode(auth), 0o600);
    assert.deepEqual(JSON.parse(readFileSync(auth, "utf8")), {
      schema_version: 1,
      providers: { meta: { mechanism: "oauth", access_token: "DUMMY-ACCESS-0001", obtained_via: "device_code" } },
    });
    const row = r.store.getAccount(acct.id)!;
    assert.equal(row.status, "ok");
    assert.deepEqual(completed, [acct.id]);
    assert.equal(accounts.credentialState(row), "present");
    r.advance(30 * 24 * 3_600_000);
    assert.equal(accounts.credentialState(row), "present", "an unknown expiry is not invented");
    await assert.rejects(accounts.mintLease(row), /Enable central Muse/);
    assert.equal(existsSync(sentinel.ran), false, "muse never ran");
    assert.ok(r.log.some((line) => line.includes("by=muse_oauth refresh=false expires_in_s=none store=home+vault")));
    assert.equal(r.log.filter((line) => line.includes("account.login.muse_device_retry")).length, 3);
    assert.doesNotMatch(leakSurfaces(r), /DUMMY-(ACCESS|DEVICE|ID)/);
  } finally {
    r.cleanup();
    await meta.close();
  }
});

test("flows.muse-oauth.dark: Meta unreachable for the whole code lifetime keeps the flow waiting with growing backoff until the code expires", async () => {
  const meta = await startFakeMetaDevice({ authorization: deviceAuthorization({ expires_in: 120 }) });
  const r = rig({ accounts: { loginTimeoutMs: 30 * 60_000 } });
  try {
    const { flows } = services(r, { transports: museTransports(meta) });
    const acct = account(r, "muse", "dark");
    const { flow } = await flows.start(acct, { methodId: "muse-oauth" });
    await meta.close();
    for (let i = 0; i < 30; i++) {
      r.advance(5_000);
      flows.tick();
      await new Promise((resolve) => setTimeout(resolve, 20));
      if (r.store.getLoginFlow(flow.id)?.phase !== "waiting_device") break;
    }
    const attempts = r.log.filter((line) => line.includes("account.login.muse_device_retry")).length;
    assert.equal(attempts, 4, "polls at 5, 15, 35 and 75 s: the backoff doubles");
    const done = r.store.getLoginFlow(flow.id)!;
    assert.equal(done.phase, "expired");
    assert.equal(done.retryable, true);
    assert.equal(existsSync(join(acct.homePath, "muse", "auth.json")), false);
  } finally {
    r.cleanup();
  }
});

test("museDeviceToken: lenient about expires_in, token_type, extra fields and error casing; 5xx/408/429 are transient, other errors hard", async () => {
  const cases: Array<[Parameters<typeof startFakeMetaDevice>[0], unknown]> = [
    [{ token: [granted({ expires_in: "3600" })] }, { kind: "granted", accessToken: "DUMMY-ACCESS-0001", refreshToken: "DUMMY-REFRESH-0001", expiresInSeconds: 3600 }],
    [{ token: [granted({ expires_in: 3599.7, token_type: undefined })] }, { kind: "granted", accessToken: "DUMMY-ACCESS-0001", refreshToken: "DUMMY-REFRESH-0001", expiresInSeconds: 3599 }],
    [{ token: [granted({ expires_in: "soon", refresh_token: "" })] }, { kind: "granted", accessToken: "DUMMY-ACCESS-0001", refreshToken: null, expiresInSeconds: null }],
    [{ token: [granted({ expires_in: 0 })] }, { kind: "granted", accessToken: "DUMMY-ACCESS-0001", refreshToken: "DUMMY-REFRESH-0001", expiresInSeconds: null }],
    [{ token: [{ status: 200, body: { error: "authorization_pending" } }] }, { kind: "pending" }],
    [{ token: [{ status: 400, body: { error: "SLOW_DOWN" } }] }, { kind: "slow_down" }],
    [{ token: [{ status: 200, body: { token_type: "Bearer" } }] }, { kind: "unusable" }],
    [{ token: [{ status: 502, body: {} }] }, { kind: "unavailable", status: 502 }],
    [{ token: [{ status: 408, body: {} }] }, { kind: "unavailable", status: 408 }],
    [{ token: [{ status: 400, body: { error: "invalid_client" } }] }, { kind: "refused", status: 400 }],
    [{ token: [{ status: 401, body: {} }] }, { kind: "refused", status: 401 }],
  ];
  for (const [script, expected] of cases) {
    const meta = await startFakeMetaDevice(script);
    try {
      assert.deepEqual(await museDeviceToken("DUMMY-DEVICE-CODE", 2000, meta.url), expected, JSON.stringify(script));
    } finally {
      await meta.close();
    }
  }
  const dropped = await startFakeMetaDevice({ token: [DROP] });
  try {
    await assert.rejects(museDeviceToken("DUMMY-DEVICE-CODE", 2000, dropped.url));
  } finally {
    await dropped.close();
  }
});

test("flows.muse-oauth: denial and expiry fail at once, repeated hard errors fail after three polls, an unavailable sign-in fails typed; all retryable with nothing written; cancel stops polling; retry asks for a fresh code", async () => {
  const outcomes: Array<{ label: string; token: Parameters<typeof startFakeMetaDevice>[0]; polls: number; code: string; message: RegExp }> = [
    { label: "denied", token: { token: [DENIED] }, polls: 1, code: "provider_error", message: /declined/ },
    { label: "expired", token: { token: [EXPIRED] }, polls: 1, code: "timeout", message: /expired before it was approved/ },
    { label: "unusable", token: { token: [{ status: 200, body: { token_type: "Bearer" } }] }, polls: 3, code: "invalid_credential", message: /no usable token/ },
    { label: "refused", token: { token: [{ status: 400, body: { error: "invalid_client" } }] }, polls: 3, code: "provider_error", message: /HTTP 400/ },
  ];
  for (const outcome of outcomes) {
    const meta = await startFakeMetaDevice(outcome.token);
    const r = rig();
    try {
      const { flows } = services(r, { transports: museTransports(meta) });
      const acct = account(r, "muse", outcome.label);
      const { flow } = await flows.start(acct, { methodId: "muse-oauth" });
      for (let i = 1; i < outcome.polls; i++) {
        r.advance(5_000);
        await tickPoll(flows, meta);
        assert.equal(r.store.getLoginFlow(flow.id)?.phase, "waiting_device", `${outcome.label} after ${i}`);
      }
      r.advance(5_000);
      await tickPoll(flows, meta, () => r.store.getLoginFlow(flow.id)?.phase === "failed");
      assert.equal(tokenPolls(meta), outcome.polls);
      const failed = r.store.getLoginFlow(flow.id)!;
      assert.equal(failed.error?.code, outcome.code, outcome.label);
      assert.match(failed.error?.message ?? "", outcome.message, outcome.label);
      assert.equal(failed.retryable, true);
      assert.equal(existsSync(join(acct.homePath, "muse", "auth.json")), false);
      assert.equal(existsSync(join(r.vault, "muse", acct.id)), false);
      assert.equal(r.store.getAccount(acct.id)?.status, "auth_needed");
    } finally {
      r.cleanup();
      await meta.close();
    }
  }

  const gone = await startFakeMetaDevice({ authorization: { status: 404, body: {} } });
  const r = rig();
  try {
    const { flows } = services(r, { transports: museTransports(gone) });
    const { flow } = await flows.start(account(r, "muse", "gone"), { methodId: "muse-oauth" });
    assert.equal(flow.phase, "failed");
    assert.equal(flow.error?.code, "provider_error");
    assert.match(flow.error?.message ?? "", /not available/);
    assert.equal(flow.authorizationUrl, null);
  } finally {
    r.cleanup();
    await gone.close();
  }

  const slow = await startFakeMetaDevice({ authorization: deviceAuthorization({ expires_in: 60 }) });
  const e = rig({ accounts: { loginTimeoutMs: 30 * 60_000 } });
  try {
    const { flows } = services(e, { transports: museTransports(slow) });
    const t0 = e.now();
    const { flow } = await flows.start(account(e, "muse", "slow"), { methodId: "muse-oauth" });
    assert.equal(flow.expiresAt, t0 + 60_000);
    e.advance(60_001);
    flows.tick();
    assert.equal(e.store.getLoginFlow(flow.id)?.phase, "expired");
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(tokenPolls(slow), 0, "an expired flow does not poll");
  } finally {
    e.cleanup();
    await slow.close();
  }

  const later = await startFakeMetaDevice({ token: [PENDING] });
  const c = rig();
  try {
    const { flows } = services(c, { transports: museTransports(later) });
    const acct = account(c, "muse", "cancelled");
    const { flow } = await flows.start(acct, { methodId: "muse-oauth" });
    c.advance(5_000);
    await tickPoll(flows, later);
    assert.equal(flows.cancel(flow.id).flow.phase, "cancelled");
    later.script([granted()]);
    for (let i = 0; i < 3; i++) {
      c.advance(10_000);
      flows.tick();
    }
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(tokenPolls(later), 1, "no poll after cancel");
    assert.equal(existsSync(join(acct.homePath, "muse", "auth.json")), false);
    assert.equal(existsSync(join(c.vault, "muse", acct.id)), false);
    const retried = await flows.retry(flow.id);
    assert.equal(retried.phase, "waiting_device");
    assert.equal(retried.revision, flow.revision + 1);
    assert.equal(later.requests.filter((q) => q.path === "/oidc/device/authorization/").length, 2);
  } finally {
    c.cleanup();
    await later.close();
  }
});

test("flows.muse-device: a denied login fails typed and retryable; cancelling a waiting login stops the worker without a credential", async () => {
  const r = rig({ agents: fakeMuseAgent({ FAKE_MUSE_DENY_MS: "150" }) });
  try {
    const { flows } = services(r);
    const acct = account(r, "muse", "denied");
    const { flow } = await flows.start(acct);
    const failed = await waitFor(() => {
      const f = r.store.getLoginFlow(flow.id) as LoginFlowRow;
      return f.phase === "failed" ? f : null;
    }, "muse denial", 5000, 20);
    assert.equal(failed.error?.code, "cli_failed");
    assert.equal(failed.retryable, true);
    assert.equal(r.store.getAccount(acct.id)?.status, "auth_needed");
  } finally {
    r.cleanup();
  }
  const waiting = rig({ agents: fakeMuseAgent() });
  try {
    const { flows } = services(waiting);
    const acct = account(waiting, "muse", "cancelled");
    const { flow } = await flows.start(acct);
    await waitFor(() => ((waiting.store.getLoginFlow(flow.id) as LoginFlowRow).userCode ? true : null), "muse user code", 5000, 20);
    const pid = flows.workerStatus(flow.id)?.pid as number;
    assert.equal(flows.cancel(flow.id).flow.phase, "cancelled");
    await waitFor(() => {
      try {
        process.kill(pid, 0);
        return null;
      } catch {
        return true;
      }
    }, "muse login worker killed", 3000);
    assert.equal(existsSync(join(acct.homePath, "muse", "auth.json")), false);
    assert.equal(waiting.store.getAccount(acct.id)?.status, "auth_needed");
  } finally {
    waiting.cleanup();
  }
});

test("flows.muse-api-key: the key reaches `muse auth set` only on stdin, lands in the account's auth.json + vault, and never leaks; a failing `auth set` fails typed", async () => {
  const r = rig({ agents: fakeMuseAgent() });
  try {
    const { flows, completed } = services(r);
    const acct = account(r, "muse", "keyed");
    const { flow } = await flows.start(acct, { methodId: "muse-api-key" });
    assert.equal(flow.phase, "waiting_input");
    assert.deepEqual(flow.inputFields.map((f) => [f.id, f.secret, f.inputType]), [["apiKey", true, "password"]]);
    const bad = await flows.submit(flow.id, { apiKey: "short" });
    assert.equal(bad.error?.code, "invalid_input");
    assert.equal(existsSync(join(acct.homePath, "muse", "auth.json")), false);
    const ok = await flows.submit(flow.id, { apiKey: SENTINEL_KEY });
    assert.equal(ok.phase, "succeeded");
    assert.match(ok.detail ?? "", /first use/);
    const authPath = join(acct.homePath, "muse", "auth.json");
    assert.deepEqual(JSON.parse(readFileSync(authPath, "utf8")), { schema_version: 1, providers: { meta: { api_key: SENTINEL_KEY } } });
    assert.equal(mode(authPath), 0o600);
    assert.equal(readFileSync(join(r.vault, "muse", acct.id, "muse", "auth.json"), "utf8"), readFileSync(authPath, "utf8"));
    assert.equal(r.store.getAccount(acct.id)?.status, "ok");
    assert.deepEqual(completed, [acct.id]);
    assert.doesNotMatch(leakSurfaces(r), /SENTINEL/);
  } finally {
    r.cleanup();
  }
  const failing = rig({ agents: fakeMuseAgent({ FAKE_MUSE_AUTH_SET_FAIL: "1" }) });
  try {
    const { flows } = services(failing);
    const acct = account(failing, "muse", "refused");
    const { flow } = await flows.start(acct, { methodId: "muse-api-key" });
    const failed = await flows.submit(flow.id, { apiKey: SENTINEL_KEY });
    assert.equal(failed.phase, "failed");
    assert.equal(failed.error?.code, "cli_failed");
    assert.equal(existsSync(join(acct.homePath, "muse", "auth.json")), false);
    assert.equal(failing.store.getAccount(acct.id)?.status, "auth_needed");
    assert.doesNotMatch(leakSurfaces(failing), /SENTINEL/);
  } finally {
    failing.cleanup();
  }
});

test("flows.agy-oauth: a placeholder-labelled agy account takes the signed-in Google email as its label; a chosen label stays", async () => {
  for (const [label, expected] of [["new-8hcvrm", "tormod.haugland@gmail.com"], ["personal", "personal"]] as const) {
    const r = rig({ agents: fakeAgyAgent({ FAKE_AGY_EXPECT: SENTINEL_CODE, FAKE_AGY_EMAIL: "tormod.haugland@gmail.com" }) });
    try {
      const { flows, completed } = services(r);
      const acct = account(r, "agy", label);
      const { flow } = await flows.start(acct);
      await waitFor(() => r.store.getLoginFlow(flow.id)?.phase === "waiting_input" ? true : null, "agy authorization code prompt", 5000, 20);
      const seq = r.store.lastAuditSeq();
      await flows.submit(flow.id, { code: SENTINEL_CODE });
      await waitFor(() => {
        flows.tick();
        return r.store.getLoginFlow(flow.id)?.phase === "succeeded" ? true : null;
      }, "agy credential landing", 5000, 20);
      const after = r.store.getAccount(acct.id)!;
      assert.equal(after.label, expected);
      assert.equal(after.id, acct.id);
      assert.equal(after.homePath, acct.homePath);
      assert.equal(after.status, "ok");
      assert.deepEqual(completed, [acct.id]);
      const labels = r.store.auditRows(seq).filter((row) => row.kind === "account.put").map((row) => (row.payload.account as { label: string }).label);
      assert.equal(labels.includes("tormod.haugland@gmail.com"), expected !== "personal");
      assert.equal(r.log.includes(`account.login.relabeled account=${acct.id}`), expected !== "personal");
      assert.doesNotMatch(leakSurfaces(r), /SENTINEL/);
    } finally {
      r.cleanup();
    }
  }
});

test("flows.agy-oauth: a cancelled agy login exits zero but still fails the flow", async () => {
  const r = rig({ agents: fakeAgyAgent({ FAKE_AGY_FAIL: "1" }) });
  try {
    const { flows } = services(r);
    const acct = account(r, "agy", "timeout");
    const { flow } = await flows.start(acct);
    const failed = await waitFor(() => {
      const current = r.store.getLoginFlow(flow.id) as LoginFlowRow;
      return current.phase === "failed" ? current : null;
    }, "agy auth failure", 5000, 20);
    assert.equal(failed.error?.code, "cli_failed");
    assert.equal(failed.retryable, true);
    assert.equal(existsSync(join(acct.homePath, ".gemini/antigravity-cli/antigravity-oauth-token")), false);
    assert.equal(existsSync(join(acct.homePath, ".gemini/antigravity-cli/honeybee-auth.json")), false);
    assert.equal(r.store.getAccount(acct.id)?.status, "auth_needed");
  } finally {
    r.cleanup();
  }
});

test("flows.cli-exit: a CLI that exits without a credential fails typed (process_exited, retryable); retry starts revision 2 with a new worker that succeeds", async () => {
  const r = rig({ agents: fakeCliAgent("kimi", "KIMI_CODE_HOME", "credentials/kimi-code.json", { FAKE_CLI_URL: "https://kimi.example/login", FAKE_CLI_EXIT_NO_CRED_MS: "150" }) });
  try {
    const { flows } = services(r);
    const acct = account(r, "kimi", "k");
    const { flow } = await flows.start(acct);
    const failed = await waitFor(() => {
      const f = r.store.getLoginFlow(flow.id) as LoginFlowRow;
      return f.phase === "failed" ? f : null;
    }, "failed", 5000, 20);
    assert.equal(failed.error?.code, "process_exited");
    assert.equal(failed.retryable, true);
    assert.equal(r.store.getAccount(acct.id)?.status, "auth_needed");
    // retry with a CLI that now writes the credential
    r.cfg.agents.kimi!.env = { ...r.cfg.agents.kimi!.env, FAKE_CLI_EXIT_NO_CRED_MS: "", FAKE_CLI_WRITE_AFTER_MS: "100" };
    const retried = await flows.retry(flow.id);
    assert.equal(retried.revision, 2);
    assert.equal(retried.phase, "starting");
    await waitFor(() => {
      flows.tick();
      return r.store.getLoginFlow(flow.id)?.phase === "succeeded" ? true : null;
    }, "succeeded after retry", 8000, 25);
    assert.ok(existsSync(join(r.vault, "kimi", acct.id, "credentials", "kimi-code.json")));
  } finally {
    r.cleanup();
  }
});

/** A fake Cursor access token: an unsigned JWT naming the Cursor user. */
function fakeCursorJwt(sub: string, expMs: number, nonce: string): string {
  const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${b64({ alg: "RS256" })}.${b64({ iss: "https://fake-cursor-issuer.test", sub, exp: Math.floor(expMs / 1000), nonce })}.fake`;
}

function cursorAccountHolding(r: Rig, label: string, token: string) {
  const acct = account(r, "cursor", label);
  const raw = JSON.stringify({ accessToken: token, refreshToken: "FAKE-CURSOR-REFRESH" });
  for (const dir of [acct.homePath, join(r.vault, "cursor", acct.id)]) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "auth.json"), raw);
  }
  return acct;
}

function vaultCursorToken(r: Rig, id: string): string | undefined {
  return parseCursorAuth(readFileSync(join(r.vault, "cursor", id, "auth.json"), "utf8"))?.accessToken;
}

test("flows.cursor-already-signed-in: a clean cursor-agent exit with an unchanged machine-wide login captures it (same user) instead of failing or waiting", async () => {
  const r = rig({ agents: fakeCliAgent("cursor", "CURSOR_CONFIG_DIR", "cli-config.json", { FAKE_CLI_EXIT_NO_CRED_MS: "100" }) });
  try {
    const held = fakeCursorJwt("auth0|user_a", r.now() - 60_000, "expired");
    const live = fakeCursorJwt("auth0|user_a", r.now() + 3_600_000, "live");
    const { flows } = services(r, { cursorAuthReader: async () => parseCursorAuth(JSON.stringify({ accessToken: live, refreshToken: "FAKE-LIVE-REFRESH" }), "keychain") });
    const acct = cursorAccountHolding(r, "a", held);
    const started = Date.now();
    const { flow } = await flows.start(acct);
    const done = await waitFor(() => {
      const f = r.store.getLoginFlow(flow.id) as LoginFlowRow;
      return f.phase === "succeeded" || f.phase === "failed" ? f : null;
    }, "settled", 5000, 20);
    assert.equal(done.phase, "succeeded", JSON.stringify(done.error));
    assert.ok(Date.now() - started < 5000, "settled at exit, not at the flow timeout");
    assert.equal(vaultCursorToken(r, acct.id), live);
    assert.equal(r.store.getAccount(acct.id)?.status, "ok");
    assert.ok(r.log.some((line) => line.startsWith(`account.login.captured flow=${flow.id} account=${acct.id} by=already_signed_in`)));
  } finally {
    r.cleanup();
  }
});

test("flows.cursor-stale-sign-in: a clean cursor-agent exit with an expired machine-wide login fails with what to do instead of reporting success", async () => {
  const r = rig({ agents: fakeCliAgent("cursor", "CURSOR_CONFIG_DIR", "cli-config.json", { FAKE_CLI_EXIT_NO_CRED_MS: "100" }) });
  try {
    const expired = fakeCursorJwt("auth0|user_a", r.now() - 60_000, "expired");
    const { flows } = services(r, { cursorAuthReader: async () => parseCursorAuth(JSON.stringify({ accessToken: expired }), "keychain") });
    const acct = cursorAccountHolding(r, "a", expired);
    const { flow } = await flows.start(acct);
    const done = await waitFor(() => {
      const f = r.store.getLoginFlow(flow.id) as LoginFlowRow;
      return f.phase === "succeeded" || f.phase === "failed" ? f : null;
    }, "settled", 5000, 20);
    assert.equal(done.phase, "failed");
    assert.equal(done.error?.code, "credential_stale");
    assert.match(done.error?.message ?? "", /has expired; nothing was changed\. Sign in to Cursor again, then: hive account login cursor-a/);
  } finally {
    r.cleanup();
  }
});

function cursorCommandBin(r: Rig, scripts: Record<string, string>): string {
  const bin = join(r.dir, "cursor-bin");
  mkdirSync(bin, { recursive: true });
  for (const [name, body] of Object.entries(scripts)) writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return bin;
}

const IDE_VERSION = "echo 3.31.15; echo 3eb8c13390837371c7c2f2013dc57fdbc802c750";
const AGENT_VERSION = "echo 2026.11.22-e9042b2";
const fakeAgent = () => `if [ "$1" = "--version" ]; then ${AGENT_VERSION}; exit 0; fi; exec "${process.execPath}" "${FAKE_CLI}" "$@"`;

async function cursorLogin(r: Rig, scripts: Record<string, string>, opts: { bundled?: string; live?: string | null } = {}): Promise<{ flow: LoginFlowRow; home: string }> {
  const home = join(r.dir, "user-home");
  process.env.HOME = home;
  if (opts.bundled !== undefined) {
    const bundled = cursorBundledAgentPaths(process.platform, home)[0]!;
    mkdirSync(dirname(bundled), { recursive: true });
    writeFileSync(bundled, `#!/bin/sh\n${opts.bundled}\n`, { mode: 0o755 });
  }
  const bin = cursorCommandBin(r, scripts);
  r.cfg.agents.cursor = { command: process.execPath, args: [], adapter: "cursor", env: { PATH: `${bin}:/usr/bin:/bin`, FAKE_LOGIN_HOME_ENV: "CURSOR_CONFIG_DIR", FAKE_LOGIN_FILE: "cli-config.json", FAKE_CLI_EXIT_NO_CRED_MS: "100" } } as never;
  const live = opts.live === undefined ? fakeCursorJwt("auth0|user_a", r.now() + 3_600_000, "live") : opts.live;
  const { flows } = services(r, { cursorAuthReader: async () => live === null ? null : parseCursorAuth(JSON.stringify({ accessToken: live }), "keychain") });
  const acct = cursorAccountHolding(r, "a", fakeCursorJwt("auth0|user_a", r.now() - 60_000, "old"));
  const { flow } = await flows.start(acct);
  const done = await waitFor(() => {
    const f = r.store.getLoginFlow(flow.id) as LoginFlowRow;
    return f.phase === "succeeded" || f.phase === "failed" ? f : null;
  }, "settled", 8000, 20);
  return { flow: done, home };
}

test("flows.cursor-command: a command whose --version is not Cursor's agent is skipped, so the IDE answering for agent does not count", async () => {
  const r = rig();
  const savedHome = process.env.HOME;
  try {
    const { flow } = await cursorLogin(r, { agent: `if [ "$1" = "--version" ]; then ${IDE_VERSION}; exit 0; fi; exit 9`, "cursor-agent": fakeAgent() });
    assert.equal(flow.phase, "succeeded", JSON.stringify(flow.error));
    assert.ok(r.log.some((line) => line.startsWith(`account.login.cursor_command flow=${flow.id} path=`) && line.endsWith("/cursor-agent")));
  } finally {
    process.env.HOME = savedHome;
    r.cleanup();
  }
});

test("flows.cursor-command: Cursor's bundled agent is used when agent and cursor-agent on PATH are not the agent", async () => {
  const r = rig();
  const savedHome = process.env.HOME;
  try {
    const { flow, home } = await cursorLogin(r, { agent: IDE_VERSION, "cursor-agent": "exit 1" }, { bundled: fakeAgent() });
    assert.equal(flow.phase, "succeeded", JSON.stringify(flow.error));
    assert.ok(r.log.includes(`account.login.cursor_command flow=${flow.id} path=${cursorBundledAgentPaths(process.platform, home)[0]}`));
  } finally {
    process.env.HOME = savedHome;
    r.cleanup();
  }
});

test("flows.cursor-command: when no candidate is Cursor's agent, the login says the Cursor IDE and its cursor command are needed", async () => {
  const r = rig();
  const savedHome = process.env.HOME;
  try {
    const { flow } = await cursorLogin(r, { agent: IDE_VERSION, "cursor-agent": "exit 1" }, { live: null });
    assert.equal(flow.error?.code, "cli_missing");
    assert.match(flow.error?.message ?? "", /tried agent \(printed "3\.31\.15", not a Cursor agent version\), cursor-agent \(did not run\), .*cursor-agent \(not found\)\)\..*Install the Cursor IDE/);
    assert.equal(flow.error?.cli?.reason, "not_agent", "login carries the same CLI facts a refused spawn does (HON-40)");
    assert.match(flow.error?.cli?.path ?? "", /\/agent$/);
    assert.equal(flow.error?.cli?.version, "3.31.15");
    assert.equal(flow.error?.cli?.minVersion, "2026.06.02");
    assert.equal(flow.error?.cli?.fix, "curl https://cursor.com/install -fsS | bash");
  } finally {
    process.env.HOME = savedHome;
    r.cleanup();
  }
});

function ptyThatExitsOneWhenTheCommandIsMissing() {
  const launched: string[] = [];
  const spawner: ReturnType<typeof pipeSpawner> = {
    kind: "pty",
    spawn: (launch) => {
      launched.push(launch.command);
      return { pid: -1, write: () => undefined, onData: () => undefined, onExit: (cb) => void setImmediate(() => cb(1, null)), kill: () => undefined };
    },
  };
  return { spawner, launched };
}

test("flows.grok-missing: without a grok executable the login and its retry fail at once with cli_missing and the install command, and nothing is launched (APY-77)", async () => {
  const r = rig();
  const savedHome = process.env.HOME;
  const home = join(r.dir, "user-home");
  const emptyBin = join(r.dir, "empty-bin");
  const fallback = join(home, ".local", "bin");
  try {
    process.env.HOME = home;
    mkdirSync(emptyBin, { recursive: true });
    r.cfg.agents.grok = { ...r.cfg.agents.grok!, env: { PATH: emptyBin } };
    const { spawner, launched } = ptyThatExitsOneWhenTheCommandIsMissing();
    const { flows } = services(r, { spawner, executableFallbackDirs: [fallback] });
    const acct = account(r, "grok", "new");
    const { flow } = await flows.start(acct);
    const done = await waitFor(() => {
      const f = r.store.getLoginFlow(flow.id) as LoginFlowRow;
      return f.phase === "failed" ? f : null;
    }, "failed", 5000, 20);
    assert.equal(done.error?.code, "cli_missing");
    assert.deepEqual(done.error?.cli, {
      reason: "missing",
      path: null,
      version: null,
      minVersion: null,
      tried: [join(emptyBin, "grok"), join(fallback, "grok")],
      fix: "curl -fsSL https://x.ai/cli/install.sh | bash",
    });
    assert.match(done.error?.message ?? "", /grok.*was not found.*Install xAI's Grok CLI from x\.ai\/cli/);
    assert.equal(done.retryable, false);
    const retried = await flows.retry(flow.id);
    assert.equal(retried.error?.code, "cli_missing");
    assert.equal(retried.retryable, false);
    assert.deepEqual(launched, []);

    mkdirSync(fallback, { recursive: true });
    writeFileSync(join(fallback, "grok"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    await flows.start(acct);
    assert.deepEqual(launched, [join(fallback, "grok")], "installing grok is seen by the next login");
    await waitFor(() => r.log.some((op) => op.startsWith("account.login.exited")) || null, "worker exit settled", 5000, 20);
  } finally {
    process.env.HOME = savedHome;
    r.cleanup();
  }
});

test("flows.grok-missing: the login runs the grok path the agent config spawns, and names it when it is gone (APY-77)", async () => {
  const r = rig();
  try {
    const configured = join(r.dir, "vendor", "grok");
    r.cfg.agents.grok = { ...r.cfg.agents.grok!, command: configured, env: { PATH: "" } };
    const { spawner, launched } = ptyThatExitsOneWhenTheCommandIsMissing();
    const { flows } = services(r, { spawner, executableFallbackDirs: [] });
    const acct = account(r, "grok", "configured");
    const { flow } = await flows.start(acct);
    assert.equal(flow.error?.code, "cli_missing");
    assert.deepEqual(flow.error?.cli?.tried, [configured]);
    assert.equal(flow.error?.cli?.fix, null);
    mkdirSync(dirname(configured), { recursive: true });
    writeFileSync(configured, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    await flows.start(acct);
    assert.deepEqual(launched, [configured]);
    await waitFor(() => r.log.some((op) => op.startsWith("account.login.exited")) || null, "worker exit settled", 5000, 20);
  } finally {
    r.cleanup();
  }
});

test("flows.cursor-identity: a login that lands as another Cursor user fails at once with different_account and changes nothing; --replace-account takes it", async () => {
  const r = rig({ agents: fakeCliAgent("cursor", "CURSOR_CONFIG_DIR", "cli-config.json", { FAKE_CLI_URL: "https://cursor.com/loginDeepControl?mode=login", FAKE_CLI_HANG: "1" }) });
  try {
    let liveRaw: string | null = null;
    const { flows } = services(r, { cursorAuthReader: async () => parseCursorAuth(liveRaw, "keychain") });
    const held = fakeCursorJwt("auth0|user_a", r.now() - 60_000, "held");
    const acct = cursorAccountHolding(r, "a", held);
    const { flow } = await flows.start(acct);
    await waitFor(() => (r.store.getLoginFlow(flow.id)?.authorizationUrl ? true : null), "url", 5000, 20);
    const pid = flows.workerStatus(flow.id)?.pid as number;
    // Someone signs Cursor in as another user while the flow waits.
    liveRaw = JSON.stringify({ accessToken: fakeCursorJwt("auth0|user_b", r.now() + 3_600_000, "b"), refreshToken: "FAKE-B-REFRESH" });
    const failed = await waitFor(() => {
      flows.tick();
      const f = r.store.getLoginFlow(flow.id) as LoginFlowRow;
      return f.phase === "failed" ? f : null;
    }, "failed", 5000, 25);
    assert.equal(failed.error?.code, "different_account");
    assert.match(failed.error?.message ?? "", /belongs to a different Cursor user than cursor-a; nothing was changed/);
    assert.match(failed.error?.message ?? "", /hive account login cursor-a --replace-account$/, "the instruction survives");
    assert.equal(failed.retryable, true);
    assert.equal(vaultCursorToken(r, acct.id), held, "the vault keeps the account's own login");
    await waitFor(() => { try { process.kill(pid, 0); return null; } catch { return true; } }, "worker killed", 4000);

    // The operator says to take it anyway: the next sign-in lands as user_b.
    const replaced = await flows.start(acct, { replaceAccount: true });
    await waitFor(() => (r.store.getLoginFlow(replaced.flow.id)?.authorizationUrl ? true : null), "url 2", 5000, 20);
    liveRaw = JSON.stringify({ accessToken: fakeCursorJwt("auth0|user_b", r.now() + 7_200_000, "b2"), refreshToken: "FAKE-B-REFRESH-2" });
    const landed = await waitFor(() => {
      r.advance(1_000);
      flows.tick();
      const f = r.store.getLoginFlow(replaced.flow.id) as LoginFlowRow;
      return f.phase === "succeeded" || f.phase === "failed" ? f : null;
    }, "replaced landed", 5000, 25);
    assert.equal(landed.phase, "succeeded", JSON.stringify(landed.error));
    assert.equal(cursorTokenSub(vaultCursorToken(r, acct.id)), "auth0|user_b");
    await flows.shutdown();
  } finally {
    r.cleanup();
  }
});

function cursorTokenSub(token: string | undefined): string | null {
  if (!token) return null;
  return (JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString("utf8")) as { sub: string }).sub;
}

test("flows.expiry+cancel: expiry kills the worker and marks expired; cancel kills and marks cancelled; cancel on a terminal flow is a no-op; a landed credential is never un-done by a late cancel", async () => {
  const r = rig({ agents: fakeCliAgent("cursor", "CURSOR_CONFIG_DIR", "cli-config.json", { FAKE_CLI_URL: "https://cursor.com/loginDeepControl?mode=login", FAKE_CLI_HANG: "1" }) });
  try {
    const { flows } = services(r);
    const acct = account(r, "cursor", "c");
    const { flow } = await flows.start(acct);
    await waitFor(() => (r.store.getLoginFlow(flow.id)?.authorizationUrl ? true : null), "url", 5000, 20);
    const pid = flows.workerStatus(flow.id)?.pid as number;
    r.advance(r.cfg.accounts.loginTimeoutMs + 1);
    flows.tick();
    const expired = r.store.getLoginFlow(flow.id) as LoginFlowRow;
    assert.equal(expired.phase, "expired");
    assert.equal(expired.error?.code, "timeout");
    await waitFor(() => {
      try {
        process.kill(pid, 0);
        return null;
      } catch {
        return true;
      }
    }, "worker killed on expiry", 4000);
    assert.equal(flows.cancel(flow.id).applied, false, "terminal flows are not re-cancelled");

    const second = await flows.start(acct);
    await waitFor(() => (r.store.getLoginFlow(second.flow.id)?.authorizationUrl ? true : null), "url 2", 5000, 20);
    const pid2 = flows.workerStatus(second.flow.id)?.pid as number;
    const cancelled = flows.cancel(second.flow.id);
    assert.equal(cancelled.applied, true);
    assert.equal(cancelled.flow.phase, "cancelled");
    await waitFor(() => {
      try {
        process.kill(pid2, 0);
        return null;
      } catch {
        return true;
      }
    }, "worker killed on cancel", 4000);
    assert.equal(flows.hasRunner(second.flow.id), false);
    assert.doesNotMatch(leakSurfaces(r), /tmux/);
  } finally {
    r.cleanup();
  }
});

test("flows.select-method: switching methods on a live flow stops the worker, bumps the revision and starts the new method; unknown methods refuse typed", async () => {
  const r = rig({ agents: fakeCliAgent("codex", "CODEX_HOME", "auth.json", { FAKE_CLI_URL: "https://auth.openai.com/oauth/authorize?x=1", FAKE_CLI_HANG: "1" }) });
  try {
    const { flows } = services(r, { transports: { openaiKeyCheck: async () => "valid" } });
    const acct = account(r, "codex", "sw");
    const { flow } = await flows.start(acct);
    assert.equal(flow.methodId, "codex-browser");
    await waitFor(() => (r.store.getLoginFlow(flow.id)?.phase === "waiting_browser" ? true : null), "waiting_browser", 5000, 20);
    const pid = flows.workerStatus(flow.id)?.pid as number;
    await assert.rejects(() => flows.selectMethod(flow.id, "nope"), (e: unknown) => e instanceof LoginFlowRefusal && e.code === "login_method_unsupported");
    const switched = await flows.selectMethod(flow.id, "codex-api-key");
    assert.equal(switched.methodId, "codex-api-key");
    assert.equal(switched.revision, 2);
    assert.equal(switched.phase, "waiting_input");
    assert.equal(switched.authorizationUrl, null);
    assert.throws(() => process.kill(pid, 0), "old worker gone");
    const done = await flows.submit(flow.id, { apiKey: "sk-switched-key-value" });
    assert.equal(done.phase, "succeeded");
    await assert.rejects(() => flows.selectMethod(flow.id, "codex-browser"), (e: unknown) => e instanceof LoginFlowRefusal && e.code === "login_flow_refused");
  } finally {
    r.cleanup();
  }
});

test("flows.refusals: no recipe / non-remote method / pty_unavailable are typed failures on the flow row (never a terminal, never tmux); a removed account stops its worker", async () => {
  const r = rig({ agents: fakeCliAgent("grok", "GROK_HOME", "auth.json", { FAKE_CLI_URL: "https://accounts.x.ai/x", FAKE_CLI_HANG: "1" }) });
  try {
    const { flows } = services(r, { spawner: null });
    const stub = account(r, "stub", "s");
    const noRecipe = await flows.start(stub);
    assert.equal(noRecipe.flow.phase, "failed");
    assert.equal(noRecipe.flow.error?.code, "unsupported_method");
    assert.equal(noRecipe.flow.retryable, false);
    assert.deepEqual(noRecipe.flow.methods, []);

    const codex = account(r, "codex", "remote");
    const remoteBrowser = await flows.start(codex, { remote: true, methodId: "codex-browser" });
    assert.equal(remoteBrowser.flow.phase, "failed");
    assert.equal(remoteBrowser.flow.error?.code, "unsupported_method");

    const grok = account(r, "grok", "tty");
    const noPty = await flows.start(grok);
    assert.equal(noPty.flow.phase, "failed");
    assert.equal(noPty.flow.error?.code, "pty_unavailable");
    assert.doesNotMatch(JSON.stringify(noPty.flow), /tmux/);
  } finally {
    r.cleanup();
  }
  const r2 = rig({ agents: fakeCliAgent("grok", "GROK_HOME", "auth.json", { FAKE_CLI_URL: "https://accounts.x.ai/x", FAKE_CLI_HANG: "1" }) });
  try {
    const { flows } = services(r2);
    const grok = account(r2, "grok", "gone");
    const { flow } = await flows.start(grok);
    await waitFor(() => (r2.store.getLoginFlow(flow.id)?.authorizationUrl ? true : null), "url", 5000, 20);
    const pid = flows.workerStatus(flow.id)?.pid as number;
    await flows.abandonAccount(grok.id);
    r2.store.removeAccount(grok.id);
    assert.equal(r2.store.getLoginFlow(flow.id), null, "flows cascade with the account");
    assert.throws(() => process.kill(pid, 0));
    assert.ok(r2.store.auditRows().some((row) => row.kind === "login_flow.removed" && row.payload.reason === "account_removed"));
  } finally {
    r2.cleanup();
  }
});

test("flows.boot: a live flow from a previous daemon is marked interrupted (retryable); legacy hive-login-* tmux seats are killed only for accounts this store owns; shutdown kills every worker", async () => {
  const r = rig({ agents: fakeCliAgent("kimi", "KIMI_CODE_HOME", "credentials/kimi-code.json", { FAKE_CLI_URL: "https://kimi.example/login", FAKE_CLI_HANG: "1" }) });
  try {
    const first = services(r);
    const acct = account(r, "kimi", "boot");
    account(r, "claude", "ada.example");
    const { flow } = await first.flows.start(acct);
    await waitFor(() => (r.store.getLoginFlow(flow.id)?.authorizationUrl ? true : null), "url", CLI_READY_TIMEOUT_MS, 20);
    const pid = first.flows.workerStatus(flow.id)?.pid as number;
    await first.flows.shutdown();
    assert.throws(() => process.kill(pid, 0), "shutdown kills the worker");
    assert.equal(r.store.getLoginFlow(flow.id)?.phase, "waiting_browser", "the row is untouched by shutdown");

    const tmuxCalls: string[][] = [];
    const second = services(r, {
      tmuxExec: (args) => {
        tmuxCalls.push(args);
        if (args.includes("list-sessions")) return { status: 0, stdout: "hive-login-kimi-boot\nhive-login-claude-ada_example\nhive-login-somebody-else\nmy-shell\n" };
        return { status: 0, stdout: "" };
      },
    });
    const report = second.flows.reconcileAtBoot();
    assert.deepEqual(report.interrupted, [flow.id]);
    const interrupted = r.store.getLoginFlow(flow.id) as LoginFlowRow;
    assert.equal(interrupted.phase, "interrupted");
    assert.equal(interrupted.error?.code, "daemon_restarted");
    assert.equal(interrupted.retryable, true);
    assert.equal(interrupted.authorizationUrl, null, "a stale URL is withdrawn");
    assert.deepEqual(report.legacySeatsKilled, ["hive-login-kimi-boot", "hive-login-claude-ada_example"]);
    const kills = tmuxCalls.filter((c) => c.includes("kill-session")).map((c) => c[c.length - 1]);
    assert.deepEqual(kills, ["=hive-login-kimi-boot:", "=hive-login-claude-ada_example:"], "exact targets; nobody else's session is touched");
    // submit after restart is an honest interrupted answer, and retry works
    const retried = await second.flows.retry(flow.id);
    assert.equal(retried.revision, 2);
    await waitFor(() => (r.store.getLoginFlow(flow.id)?.authorizationUrl ? true : null), "url after retry", CLI_READY_TIMEOUT_MS, 20);
    await second.flows.shutdown();
  } finally {
    r.cleanup();
  }
});

test("flows.pkce: the authorization URL carries a challenge and an independent state — never the verifier", async () => {
  const r = rig();
  try {
    const exchanges: Array<{ codeVerifier: string; state: string }> = [];
    const { flows } = services(r, { transports: { claudeTokenExchange: async (i) => { exchanges.push({ codeVerifier: i.codeVerifier, state: i.state }); return null; } } });
    const acct = account(r, "claude", "pkce");
    const { flow } = await flows.start(acct);
    const url = new URL(flow.authorizationUrl as string);
    await flows.submit(flow.id, { code: "x#y" });
    const verifier = exchanges[0]!.codeVerifier;
    assert.ok(verifier.length >= 40);
    assert.notEqual(url.searchParams.get("state"), verifier);
    assert.doesNotMatch(flow.authorizationUrl as string, new RegExp(verifier));
    assert.doesNotMatch(leakSurfaces(r), new RegExp(verifier), "the verifier never leaves daemon memory");
  } finally {
    r.cleanup();
  }
});

test("flows.worker-env: a login worker gets an allowlisted environment — the daemon's provider keys never reach a vendor CLI", () => {
  const env = workerBaseEnv({ PATH: "/bin", HOME: "/h", OPENAI_API_KEY: "sk-daemon-secret", ANTHROPIC_API_KEY: "sk-ant-daemon", GH_TOKEN: "ghp", TMUX: "x", HTTPS_PROXY: "http://p", LANG: "C" });
  assert.deepEqual(env, { PATH: "/bin", HOME: "/h", HTTPS_PROXY: "http://p", LANG: "C" });
  assert.ok(!WORKER_ENV_ALLOWLIST.some((k) => /KEY|TOKEN|SECRET|TMUX/i.test(k)));
});

test("flows.races: a superseded worker's late exit never fails its successor; cancel during a method switch wins", async () => {
  const r = rig({ agents: fakeCliAgent("codex", "CODEX_HOME", "auth.json", { FAKE_CLI_URL: "https://auth.openai.com/oauth/authorize?x=1", FAKE_CLI_HANG: "1" }) });
  try {
    const { flows } = services(r, { transports: { openaiKeyCheck: async () => "valid" } });
    const acct = account(r, "codex", "race");
    const { flow } = await flows.start(acct);
    await waitFor(() => (r.store.getLoginFlow(flow.id)?.authorizationUrl ? true : null), "url", CLI_READY_TIMEOUT_MS, 20);
    // cancel → retry immediately: the old worker is still dying while the new one starts
    flows.cancel(flow.id);
    const retried = await flows.retry(flow.id);
    assert.equal(retried.revision, 2);
    await waitFor(() => (r.store.getLoginFlow(flow.id)?.authorizationUrl ? true : null), "url after retry", CLI_READY_TIMEOUT_MS, 20);
    await new Promise((resolve) => setTimeout(resolve, 700));
    const after = r.store.getLoginFlow(flow.id) as LoginFlowRow;
    assert.equal(after.phase, "waiting_browser", "the first worker's exit was not attributed to revision 2");
    assert.ok(flows.workerStatus(flow.id)?.alive, "revision 2's worker is alive");

    // cancel racing a method switch: the cancel wins, no third worker
    const switching = flows.selectMethod(flow.id, "codex-api-key");
    const cancelled = flows.cancel(flow.id);
    assert.equal(cancelled.applied, true);
    await assert.rejects(switching, (e: unknown) => e instanceof LoginFlowRefusal && e.code === "login_flow_refused");
    assert.equal(r.store.getLoginFlow(flow.id)?.phase, "cancelled");
    assert.equal(flows.hasRunner(flow.id), false);
  } finally {
    r.cleanup();
  }
});

test("flows.split-code: Claude's pasted code#state splits, a bare code uses the flow state, garbage is rejected", () => {
  assert.deepEqual(splitClaudeCode("abc#st", "flow"), { code: "abc", state: "st" });
  assert.deepEqual(splitClaudeCode("  abc  ", "flow"), { code: "abc", state: "flow" });
  assert.equal(splitClaudeCode("a b", "flow"), null);
  assert.equal(splitClaudeCode("#x", "flow"), null);
  assert.equal(splitClaudeCode("", "flow"), null);
});

test("flows.foreign-home: no login starts, retries or captures into an account whose home is outside homesDir; nothing is written to that home or the vault", async () => {
  const r = rig();
  try {
    const { accounts, flows } = services(r);
    const refusal = (id: string) => (e: unknown) =>
      e instanceof LoginFlowRefusal &&
      e.code === "login_method_unsupported" &&
      e.message.includes(`account ${id}'s home `) &&
      e.message.includes(`is outside Honeybee's account homes (${r.homes}); Honeybee never writes a sign-in into a home it does not own.`) &&
      e.message.endsWith(`Sign in to that home yourself, then run: hive account restored ${id}`);
    const methods: Array<[string, string]> = [["claude", "claude-oauth"], ["codex", "codex-api-key"], ["codex", "codex-device"], ["opencode", "opencode-api-key"], ["muse", "muse-oauth"], ["muse", "muse-api-key"], ["muse", "muse-device"]];
    for (const [harness, methodId] of methods) {
      const id = `${harness}-${methodId}-machine`;
      const home = join(r.dir, "machine", id);
      const foreign = r.store.createAccount({ id, harness, homePath: home, label: id, status: "auth_needed" });
      await assert.rejects(flows.start(foreign, { methodId }), refusal(id), `${methodId} start`);
      await assert.rejects(flows.start(foreign), refusal(id), `${harness} default start`);
      await assert.rejects(flows.start(foreign, { remote: true }), refusal(id), `${harness} remote start`);
      assert.equal(existsSync(home), false, `${id}: the foreign home is never created`);
    }
    assert.deepEqual(r.store.listLoginFlows(), []);

    const sibling = r.store.createAccount({ id: "codex-sibling", harness: "codex", homePath: `${r.homes}-sibling`, label: "sibling", status: "auth_needed" });
    await assert.rejects(flows.start(sibling, { methodId: "codex-api-key" }), refusal(sibling.id));
    const root = r.store.createAccount({ id: "codex-root", harness: "codex", homePath: r.homes, label: "root", status: "auth_needed" });
    await assert.rejects(flows.start(root, { methodId: "codex-api-key" }), refusal(root.id));

    const machine = join(r.dir, "machine", "codex-live");
    const raw = JSON.stringify({ OPENAI_API_KEY: SENTINEL_KEY });
    const live = r.store.createAccount({ id: "codex-live", harness: "codex", homePath: machine, label: "live", status: "auth_needed" });
    assert.throws(
      () => accounts.persistCredentialCapture(live, "auth.json", raw, { "auth.json": raw }),
      /account codex-live's home .* is outside Honeybee's account homes \(.*\); Honeybee never captures credentials from a home it does not own/,
    );
    assert.equal(existsSync(machine), false);
    assert.equal(existsSync(join(r.vault, "codex", "codex-live")), false, "nothing reaches the vault");
    assert.equal(r.store.getAccount("codex-live")!.lastLoginAt, null);
    assert.equal(r.store.getAccount("codex-live")!.status, "auth_needed");

    const owned = account(r, "codex", "owned");
    const stored = accounts.persistCredentialCapture(owned, "auth.json", raw, { "auth.json": raw });
    assert.equal(stored.ok, true, "an account home inside homesDir is unaffected");
    const { flow } = await flows.start(account(r, "codex", "keyed"), { methodId: "codex-api-key" });
    assert.equal(flow.phase, "waiting_input");
    await flows.cancel(flow.id);
  } finally {
    r.cleanup();
  }
});

function redactionSurfaces(r: Rig): string {
  const mirror = r.store.listLoginFlows().map((flow) => Object.fromEntries(MIRROR_LOGIN_FLOW_KEYS.map((key) => [key, flow[key]])));
  return `${leakSurfaces(r)}\n${JSON.stringify(mirror)}`;
}

test("redaction: OpenCode false fields remain private and unsafe base URLs refuse before checking", async () => {
  const r = rig();
  let checks = 0;
  const { flows } = services(r, { transports: { openaiKeyCheck: async () => { checks++; return "valid"; } } });
  try {
    const a = account(r, "opencode", "redaction");
    const { flow } = await flows.start(a);
    for (const baseUrl of ["https://u:short-pass@proxy.example/v1", "https://proxy.example/v1?key=short-key", "https://proxy.example/v1#short-token"]) {
      const rejected = await flows.submit(flow.id, { provider: "openai", apiKey: SENTINEL_KEY, baseUrl });
      assert.equal(rejected.error?.code, "invalid_input");
      assert.equal(checks, 0);
      assert.ok(!redactionSurfaces(r).includes(baseUrl));
    }
    const values = { provider: "openai", apiKey: SENTINEL_KEY, baseUrl: "https://proxy.example/private-value", organization: "org-short-credential", project: "project-short-credential" };
    const done = await flows.submit(flow.id, values);
    assert.equal(done.phase, "succeeded");
    assert.equal(checks, 1);
    const config = readFileSync(join(a.homePath, "opencode.json"), "utf8");
    for (const value of [values.baseUrl, values.organization, values.project]) {
      assert.ok(config.includes(value));
      assert.ok(!redactionSurfaces(r).includes(value));
    }
  } finally {
    await flows.shutdown();
    r.cleanup();
  }
});

test("redaction: thrown input and encoded variants never reach flow, audit, mirror or logs", async () => {
  for (const harness of ["claude", "codex", "opencode"]) {
    const r = rig();
    const values: Record<string, string> = harness === "claude" ? { code: 'short-code-"&/' } : { apiKey: "sk-short-credential", ...(harness === "opencode" ? { provider: "openai", baseUrl: "https://proxy.example/short", organization: 'short-org-"&/', project: "short-project" } : {}) };
    const variants = Object.values(values).flatMap((value) => {
      const once = encodeURIComponent(value);
      const twice = encodeURIComponent(once);
      const thrice = encodeURIComponent(twice);
      const lowerFirst = once.replace(/%[0-9a-f]{2}/gi, (part) => part.toLowerCase());
      return [value, once, twice, thrice, encodeURIComponent(lowerFirst), encodeURIComponent(encodeURIComponent(lowerFirst)), twice.replace(/%[0-9a-f]{2}/gi, (part) => part.toLowerCase()), JSON.stringify(value).slice(1, -1), Buffer.from(value).toString("base64")];
    });
    const explode = async (): Promise<never> => { throw new Error(`provider failed ${variants.join(" ")} https://proxy.example/short/models`); };
    const { flows } = services(r, { transports: { openaiKeyCheck: explode, claudeTokenExchange: explode } });
    try {
      const { flow } = await flows.start(account(r, harness, "thrown"), { methodId: harness === "claude" ? "claude-oauth" : harness === "codex" ? "codex-api-key" : "opencode-api-key" });
      const failed = await flows.submit(flow.id, values);
      assert.equal(failed.error?.code, "provider_error");
      assert.match(failed.error.message, /provider failed/);
      for (const value of variants.filter((value) => value !== "openai" && value.length > 5)) assert.ok(!redactionSurfaces(r).includes(value), `${harness} leaked a submitted encoding`);
    } finally {
      await flows.shutdown();
      r.cleanup();
    }
  }
});

test("redaction: every CLI recipe strips credential queries and fragments before persistence", async () => {
  const words = ["code", "token", "access_token", "id_token", "refresh_token", "password", "secret", "apikey", "api_key", "key", "auth", "assertion", "session", "credential", "passwd", "cookie", "signature", "sig", "secrets", "tokens", "credentials", "secret_ref", "secret-ref", "secretref", "authorization", "bearer", "otp", "passphrase", "pin", "private-key", "accessKey", "signing_key", "sessionKey", "auth-key", "encryption_key", "masterKey", "code_verifier", "client_secret", "codeChallengeEvil", "Code", "ToKeNs"];
  for (const [harness, homeEnv, file, host] of [["grok", "GROK_HOME", "auth.json", "accounts.x.ai"], ["kimi", "KIMI_CODE_HOME", "credentials/kimi-code.json", "auth.kimi.com"], ["agy", "HOME", ".gemini/antigravity-cli/antigravity-oauth-token", "accounts.google.com"], ["codex", "CODEX_HOME", "auth.json", "auth.openai.com"], ["muse", "XDG_CONFIG_HOME", "muse/auth.json", "auth.meta.com"], ["cursor", "CURSOR_CONFIG_DIR", "auth.json", "cursor.com"]]) {
    const url = new URL(`https://${host}/${harness === "cursor" ? "loginDeepControl" : harness === "agy" ? "o/oauth2/auth" : "oauth/authorize"}?client_id=app&redirect_uri=https%3A%2F%2Fcallback.example%2Fdone&state=nonce&nonce=public-nonce&scope=openid&code_challenge=public-challenge&code_challenge_method=S256`);
    if (harness === "cursor") url.searchParams.set("challenge", "public-challenge");
    for (const word of words) url.searchParams.set(word, `planted-${word}-value`);
    url.hash = "fragment-credential";
    const r = rig({ agents: fakeCliAgent(harness!, homeEnv!, file!, { FAKE_CLI_URL: url.toString(), FAKE_CLI_HANG: "1" }) });
    const { flows } = services(r);
    try {
      const { flow } = await flows.start(account(r, harness!, "url"));
      const ready = await waitFor(() => { const f = r.store.getLoginFlow(flow.id); return f?.authorizationUrl ? f : null; }, "sanitized URL", CLI_READY_TIMEOUT_MS, 20);
      const clean = new URL(ready.authorizationUrl!);
      if (harness === "cursor") {
        assert.deepEqual([...clean.searchParams], [["challenge", "public-challenge"]]);
      } else {
        assert.equal(clean.searchParams.get("client_id"), "app");
        assert.equal(clean.searchParams.get("redirect_uri"), "https://callback.example/done");
        assert.equal(clean.searchParams.get("state"), "nonce");
        assert.equal(clean.searchParams.get("scope"), "openid");
        assert.equal(clean.searchParams.get("nonce"), harness === "codex" || harness === "agy" ? null : "public-nonce");
        assert.equal(clean.searchParams.get("code_challenge"), "public-challenge");
        assert.equal(clean.searchParams.get("code_challenge_method"), "S256");
      }
      for (const word of words) assert.equal(clean.searchParams.has(word), false, word);
      assert.doesNotMatch(redactionSurfaces(r), /planted-|fragment-credential/);
    } finally {
      await flows.shutdown();
      r.cleanup();
    }
  }
});

test("redaction: userinfo and nested credentials refuse; Claude flag is restricted to its built policy", () => {
  const policy = ACCOUNT_RECIPES.claude!.loginFlow.authorizationUrl!;
  const built = claudeAuthorizeUrl("synthetic-verifier", "nonce");
  assert.equal(safeAuthorizationUrl(built, policy), built);
  assert.equal(new URL(safeAuthorizationUrl(built, "cli")!).searchParams.has("code"), false);
  assert.equal(new URL(safeAuthorizationUrl(built.replace("code=true", "code=planted-code"), policy)!).searchParams.has("code"), false);
  assert.equal(safeAuthorizationUrl("https://u:planted@accounts.x.ai/authorize", "cli"), null);
  assert.equal(safeAuthorizationUrl("https://accounts.x.ai/authorize?return=https%3A%2F%2Fevil.example%2F%3Ftoken%3Dplanted", "cli"), null);
  assert.equal(safeAuthorizationUrl("https://evil.example/authorize", policy), null);
  assert.equal(safeAuthorizationUrl("https://claude.com/cai/oauth/authorize?unknown=planted", policy), "https://claude.com/cai/oauth/authorize");
});

test("redaction: unsafe CLI URLs fail typed without reaching persisted or mirrored fields", async () => {
  for (const [harness, homeEnv, file] of [["grok", "GROK_HOME", "auth.json"], ["kimi", "KIMI_CODE_HOME", "credentials/kimi-code.json"], ["agy", "HOME", ".gemini/antigravity-cli/antigravity-oauth-token"], ["codex", "CODEX_HOME", "auth.json"], ["muse", "XDG_CONFIG_HOME", "muse/auth.json"], ["cursor", "CURSOR_CONFIG_DIR", "auth.json"]]) {
    const cursor = harness === "cursor";
    const endpoint = cursor ? "cursor.com/loginDeepControl" : "auth.openai.com/oauth/authorize";
    const redirect = cursor ? "redirectTarget" : "redirect_uri";
    const state = cursor ? "uuid" : "state";
    for (const url of [
      `https://user:planted-pass@${endpoint}?client_id=app`,
      `https://${endpoint}?${redirect}=https%3A%2F%2Fcallback.example%2F%3Ftoken%3Dplanted-nested`,
      `https://${endpoint}?${state}=sk-planted-key-0123456789abcdef`,
      `https://${endpoint}?${redirect}=https%3A%2F%2Fu%3Aplanted-nested-pass%40callback.example%2Fdone`,
      `https://${endpoint}?${state}=%7B%22access_token%22%3A%22planted-json%22%7D`,
    ]) {
      const r = rig({ agents: fakeCliAgent(harness!, homeEnv!, file!, { FAKE_CLI_URL: url, FAKE_CLI_HANG: "1" }) });
      const { flows } = services(r);
      try {
        const { flow } = await flows.start(account(r, harness!, "refused"));
        const failed = await waitFor(() => { const f = r.store.getLoginFlow(flow.id); return f?.phase === "failed" ? f : null; }, `unsafe URL refused ${harness} ${url}`, CLI_READY_TIMEOUT_MS, 20);
        assert.equal(failed.error?.code, "provider_error");
        assert.equal(failed.authorizationUrl, null);
        assert.doesNotMatch(redactionSurfaces(r), /planted-/);
      } finally {
        await flows.shutdown();
        r.cleanup();
      }
    }
  }
});

test("redaction: CLI-echoed callback URLs never project codes, tokens or fragments", async () => {
  for (const [harness, homeEnv, file] of [["grok", "GROK_HOME", "auth.json"], ["kimi", "KIMI_CODE_HOME", "credentials/kimi-code.json"], ["agy", "HOME", ".gemini/antigravity-cli/antigravity-oauth-token"], ["codex", "CODEX_HOME", "auth.json"], ["muse", "XDG_CONFIG_HOME", "muse/auth.json"], ["cursor", "CURSOR_CONFIG_DIR", "auth.json"]]) {
    const r = rig({ agents: fakeCliAgent(harness!, homeEnv!, file!, { FAKE_CLI_URL: "https://callback.example/callback?code=planted-code&token=planted-token&client_secret=planted-secret#planted-fragment", FAKE_CLI_EXIT_NO_CRED_MS: "200" }) });
    const { flows } = services(r);
    try {
      const { flow } = await flows.start(account(r, harness!, "callback"));
      await waitFor(() => r.store.getLoginFlow(flow.id)?.phase === "failed" ? true : null, "callback process consumed", CLI_READY_TIMEOUT_MS, 20);
      assert.doesNotMatch(redactionSurfaces(r), /planted-/);
      if (harness !== "codex" && harness !== "cursor" && harness !== "agy") assert.ok(r.store.auditRows().some((row) => JSON.stringify(row.payload).includes("https://callback.example/callback")));
    } finally {
      await flows.shutdown();
      r.cleanup();
    }
  }
});

test("redaction: encoded submitted values in CLI state or userCode are held before projection", async () => {
  for (const [harness, homeEnv, file] of [["grok", "GROK_HOME", "auth.json"], ["kimi", "KIMI_CODE_HOME", "credentials/kimi-code.json"], ["agy", "HOME", ".gemini/antigravity-cli/antigravity-oauth-token"]]) {
    for (const channel of harness === "agy" ? ["url"] : ["url", "userCode"]) {
      const input = channel === "url" ? "short/planted" : "ABC";
      const encoded = channel === "url" ? encodeURIComponent(input) : Buffer.from(input).toString("base64");
      const authorize = harness === "agy" ? "https://accounts.google.com/o/oauth2/auth" : "https://auth.example/authorize";
      const r = rig({ agents: fakeCliAgent(harness!, homeEnv!, file!, { FAKE_CLI_URL: `${authorize}?state=public`, FAKE_CLI_PROMPT: harness === "agy" ? "agy" : "code", FAKE_CLI_EXPECT: input, ...(channel === "url" ? { FAKE_CLI_AFTER_INPUT_URL: `${authorize}?state=${encoded}` } : { FAKE_CLI_AFTER_INPUT_CODE: `${encoded}-AAAA` }) }) });
      const { flows } = services(r);
      try {
        const { flow } = await flows.start(account(r, harness!, "encoded"));
        await waitFor(() => r.store.getLoginFlow(flow.id)?.phase === "waiting_input" ? true : null, "prompt", CLI_READY_TIMEOUT_MS, 20);
        await flows.submit(flow.id, { code: input });
        const failed = await waitFor(() => { const f = r.store.getLoginFlow(flow.id); return f?.phase === "failed" ? f : null; }, `encoded echo refused ${harness} ${channel}`, CLI_READY_TIMEOUT_MS, 20);
        assert.equal(failed.error?.code, "provider_error");
        assert.ok(!redactionSurfaces(r).includes(encoded));
        if (input !== "ABC") assert.ok(!redactionSurfaces(r).includes(input));
      } finally {
        await flows.shutdown();
        r.cleanup();
      }
    }
  }
});


test("redaction: verified Codex and Grok authorize parameters survive byte-for-byte", async () => {
  const publicRandom = "x-sk-public-random-0123456789abcdef";
  const codex = `https://auth.openai.com/oauth/authorize?response_type=code&client_id=app_EMoamEEZ73f0CkXaXp7hrann&redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback&scope=openid%20profile%20email%20offline_access%20api.connectors.read%20api.connectors.invoke&code_challenge=${publicRandom}&code_challenge_method=S256&id_token_add_organizations=true&codex_cli_simplified_flow=true&state=${publicRandom}&originator=codex_cli_rs&allowed_workspace_id=workspace-a%2Cworkspace-b`;
  const grok = `https://auth.x.ai/authorize?response_type=code&client_id=public-client&redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fcallback&scope=openid%20profile%20offline_access&code_challenge=${publicRandom}&code_challenge_method=S256&state=${publicRandom}&nonce=public-nonce&audience=public-audience&principal_type=user&principal_id=public-principal&referrer=grok-build`;
  for (const [harness, homeEnv, url] of [["codex", "CODEX_HOME", codex], ["grok", "GROK_HOME", grok]]) {
    const r = rig({ agents: fakeCliAgent(harness!, homeEnv!, "auth.json", { FAKE_CLI_URL: url!, FAKE_CLI_HANG: "1" }) });
    const { flows } = services(r);
    try {
      const { flow } = await flows.start(account(r, harness!, "verified"));
      const ready = await waitFor(() => { const f = r.store.getLoginFlow(flow.id); return f?.authorizationUrl ? f : null; }, "verified authorize URL", CLI_READY_TIMEOUT_MS, 20);
      assert.equal(ready.authorizationUrl, url);
      const policy = ACCOUNT_RECIPES.codex!.loginFlow.methods.find((m) => m.id === "codex-browser")!.authorizationUrl!;
      if (harness === "codex") {
        assert.equal(safeAuthorizationUrl(url!, policy), url);
        assert.equal(safeAuthorizationUrl(url!.replace("auth.openai.com", "other.example"), policy), null);
        assert.equal(safeAuthorizationUrl(url!.replace("/oauth/authorize", "/other"), policy), null);
        const stripped = new URL(safeAuthorizationUrl(`${url}&code_verifier=planted-verifier&unknown=planted-unknown`, policy)!);
        assert.equal(stripped.searchParams.has("code_verifier"), false);
        assert.equal(stripped.searchParams.has("unknown"), false);
        const devicePolicy = ACCOUNT_RECIPES.codex!.loginFlow.methods.find((m) => m.id === "codex-device")!.authorizationUrl!;
        assert.equal(safeAuthorizationUrl("https://auth.openai.com/codex/device?user_code=planted-device", devicePolicy), "https://auth.openai.com/codex/device");
      }
    } finally {
      await flows.shutdown();
      r.cleanup();
    }
  }
  const claude = claudeAuthorizeUrl("synthetic-verifier", publicRandom);
  assert.equal(safeAuthorizationUrl(claude, ACCOUNT_RECIPES.claude!.loginFlow.authorizationUrl!), claude);
});

test("redaction: Kimi opaque complete URI strips user_code but keeps separate code", async () => {
  const r = rig({ agents: fakeCliAgent("kimi", "KIMI_CODE_HOME", "credentials/kimi-code.json", { FAKE_CLI_URL: "https://auth.kimi.com/device?user_code=planted-url-code&state=public-state", FAKE_CLI_CODE: "ABCD-EFGH", FAKE_CLI_HANG: "1" }) });
  const { flows } = services(r);
  try {
    const { flow } = await flows.start(account(r, "kimi", "opaque"));
    const ready = await waitFor(() => { const f = r.store.getLoginFlow(flow.id); return f?.authorizationUrl && f.userCode ? f : null; }, "Kimi separate code", CLI_READY_TIMEOUT_MS, 20);
    assert.equal(ready.authorizationUrl, "https://auth.kimi.com/device?state=public-state");
    assert.equal(ready.userCode, "ABCD-EFGH");
    assert.doesNotMatch(redactionSurfaces(r), /planted-url-code/);
  } finally {
    await flows.shutdown();
    r.cleanup();
  }
});

test("redaction: terminal patches release submitted-value redactors immediately", async () => {
  for (const terminal of ["succeeded", "failed", "cancelled", "expired", "interrupted"] as const) {
    const r = rig();
    const { flows } = services(r, { transports: { openaiKeyCheck: async () => "invalid" } });
    try {
      const { flow } = await flows.start(account(r, "codex", terminal), { methodId: "codex-api-key" });
      await flows.submit(flow.id, { apiKey: "sk-short-submitted" });
      const internal = flows as unknown as { redactors: Map<string, unknown>; patch(id: string, patch: Partial<LoginFlowRow>, reason: string): LoginFlowRow };
      assert.equal(internal.redactors.has(flow.id), true);
      const updated = internal.patch(flow.id, { phase: terminal, error: { code: "provider_error", message: "provider failed sk-short-submitted" } }, "terminal cleanup proof");
      assert.equal(updated.phase, terminal);
      assert.doesNotMatch(updated.error!.message, /sk-short-submitted/);
      assert.equal(internal.redactors.has(flow.id), false);
    } finally {
      await flows.shutdown();
      r.cleanup();
    }
  }
});


test("redaction: Muse refuses a null authorization URL as a typed terminal failure", async () => {
  const r = rig();
  const { flows } = services(r, { transports: { museDeviceAuthorize: async () => ({ ok: true, deviceCode: "private-device-code", userCode: "ABCD-EFGH", verificationUri: "https://refused.example/device", verificationUriComplete: "https://refused.example/device?code=private-device-code", expiresInSeconds: 600, intervalSeconds: 5 }) } });
  try {
    const { flow } = await flows.start(account(r, "muse", "null-url"), { methodId: "muse-oauth" });
    assert.equal(flow.phase, "failed");
    assert.equal(flow.error?.code, "provider_error");
    assert.equal(flow.authorizationUrl, null);
    assert.doesNotMatch(redactionSurfaces(r), /refused.example|private-device-code/);
  } finally {
    await flows.shutdown();
    r.cleanup();
  }
});


const STRICT_DROP_OP = "account.login.authorization_parameters_dropped ";

test("strict-drop-log: Codex policies log all future names once per flow, never values or URL", async () => {
  for (const methodId of ["codex-browser", "codex-device"]) {
    const base = methodId === "codex-browser" ? "https://auth.openai.com/oauth/authorize?client_id=public" : "https://auth.openai.com/codex/device";
    const url = `${base}${base.includes("?") ? "&" : "?"}future_option=planted-future-value&another_option=planted-another-value&future_option=planted-duplicate-value`;
    const r = rig({ agents: fakeCliAgent("codex", "CODEX_HOME", "auth.json", { FAKE_CLI_URL: url, FAKE_CLI_HANG: "1" }) });
    const { flows } = services(r);
    try {
      const { flow } = await flows.start(account(r, "codex", methodId), { methodId });
      const ready = await waitFor(() => { const f = r.store.getLoginFlow(flow.id); return f?.authorizationUrl ? f : null; }, "strict dropped URL", CLI_READY_TIMEOUT_MS, 20);
      assert.equal(ready.authorizationUrl, base);
      const lines = () => r.log.filter((line) => line.startsWith(STRICT_DROP_OP));
      assert.equal(lines().length, 1);
      assert.deepEqual(JSON.parse(lines()[0]!.slice(STRICT_DROP_OP.length)), { recipe: "codex", policy: methodId, names: ["another_option", "future_option"] });
      const policy = ACCOUNT_RECIPES.codex!.loginFlow.methods.find((m) => m.id === methodId)!.authorizationUrl!;
      const internal = flows as unknown as { sanitizeAuthorizationUrl(id: string, recipe: string, methodId: string, url: string, policy: LoginAuthorizationPolicy): string | null };
      assert.equal(internal.sanitizeAuthorizationUrl(flow.id, "codex", methodId, url, policy), base);
      assert.equal(lines().length, 1);
      assert.ok(!r.log.join("\n").includes(url));
      assert.doesNotMatch(redactionSurfaces(r), /planted-/);
    } finally {
      await flows.shutdown();
      r.cleanup();
    }
  }
});

test("strict-drop-log: unsafe and submitted-secret parameter names become marker plus count", async () => {
  const r = rig();
  const { flows } = services(r, { transports: { claudeTokenExchange: async () => null } });
  try {
    const { flow } = await flows.start(account(r, "claude", "drop-privacy"));
    const submitted = "submitted_name";
    const asking = await flows.submit(flow.id, { code: submitted });
    assert.equal(asking.phase, "waiting_input");
    const unsafe = ["not.identifier", "control\nname", "https://credential.example/private", "ghp_abcdefghijklmnopqrst", "z".repeat(65), submitted];
    const url = new URL(claudeAuthorizeUrl("synthetic-verifier", "public-state"));
    for (const name of [...unsafe, "future_option"]) url.searchParams.append(name, "planted-parameter-value");
    const internal = flows as unknown as { sanitizeAuthorizationUrl(id: string, recipe: string, methodId: string, url: string, policy: LoginAuthorizationPolicy): string | null };
    const policy = ACCOUNT_RECIPES.claude!.loginFlow.authorizationUrl!;
    const clean = internal.sanitizeAuthorizationUrl(flow.id, "claude", "claude-oauth", url.toString(), policy);
    assert.ok(clean);
    for (const name of [...unsafe, "future_option"]) assert.equal(new URL(clean).searchParams.has(name), false);
    const lines = r.log.filter((line) => line.startsWith(STRICT_DROP_OP));
    assert.equal(lines.length, 1);
    assert.deepEqual(JSON.parse(lines[0]!.slice(STRICT_DROP_OP.length)), { recipe: "claude", policy: "claude-oauth", names: ["future_option"], redacted: { name: "[redacted]", count: unsafe.length } });
    assert.ok(lines[0]!.length < 8192);
    for (const name of unsafe) assert.ok(!lines[0]!.includes(name));
    assert.doesNotMatch(lines[0]!, /planted-parameter-value|https?:/);
  } finally {
    await flows.shutdown();
    r.cleanup();
  }
});

test("strict-drop-log: Muse strict drops are logged; general CLI behavior is unchanged", async () => {
  const r = rig();
  const { flows } = services(r, { transports: { museDeviceAuthorize: async () => ({ ok: true, deviceCode: "private-device", userCode: "ABCD-EFGH", verificationUri: "https://auth.meta.com/oauth/device/?future_option=planted-value", verificationUriComplete: null, expiresInSeconds: 600, intervalSeconds: 5 }) } });
  try {
    const { flow } = await flows.start(account(r, "muse", "drop-muse"), { methodId: "muse-oauth" });
    assert.equal(flow.authorizationUrl, "https://auth.meta.com/oauth/device/");
    const lines = r.log.filter((line) => line.startsWith(STRICT_DROP_OP));
    assert.equal(lines.length, 1);
    assert.deepEqual(JSON.parse(lines[0]!.slice(STRICT_DROP_OP.length)), { recipe: "muse", policy: "muse-oauth", names: ["future_option"] });
    assert.doesNotMatch(redactionSurfaces(r), /planted-value/);
    let callbacks = 0;
    assert.equal(safeAuthorizationUrl("https://auth.example/authorize?future_option=public&state=nonce&token=planted-token", "cli", () => { callbacks++; }), "https://auth.example/authorize?future_option=public&state=nonce");
    assert.equal(callbacks, 0);
  } finally {
    await flows.shutdown();
    r.cleanup();
  }
});


test("strict-drop-log: dedupe entries release on terminal, deletion, account abandonment and shutdown", async () => {
  for (const operation of ["terminal", "deleted", "abandoned", "shutdown"]) {
    const r = rig();
    const { flows } = services(r);
    try {
      const a = account(r, "claude", `drop-${operation}`);
      const { flow } = await flows.start(a);
      const internal = flows as unknown as { strictDropLogged: Set<string>; sanitizeAuthorizationUrl(id: string, recipe: string, methodId: string, url: string, policy: LoginAuthorizationPolicy): string | null };
      const url = new URL(claudeAuthorizeUrl("synthetic-verifier", "public-state"));
      url.searchParams.set("future_option", "private-value");
      internal.sanitizeAuthorizationUrl(flow.id, "claude", "claude-oauth", url.toString(), ACCOUNT_RECIPES.claude!.loginFlow.authorizationUrl!);
      assert.equal(internal.strictDropLogged.has(flow.id), true);
      if (operation === "terminal") await flows.cancel(flow.id);
      if (operation === "deleted") { r.store.removeLoginFlow(flow.id); flows.tick(); }
      if (operation === "abandoned") await flows.abandonAccount(a.id);
      if (operation === "shutdown") await flows.shutdown();
      assert.equal(internal.strictDropLogged.has(flow.id), false);
    } finally {
      await flows.shutdown();
      r.cleanup();
    }
  }
});
