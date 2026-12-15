import "../../core/tests/hostBeeEnv.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { HiveDaemon } from "../src/daemon.ts";
import { loadNodeConfig, type AgentSpecConfig } from "../src/config.ts";
import { AccountsService } from "../src/accountsService.ts";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { RpcServer, toRpcError, type RpcConn } from "../src/rpc.ts";
import { RpcClient } from "../../cli/src/client.ts";
import { PeerCredentials } from "../src/peerCredentials.ts";
import { localTrustMessage, type LocalTrustChallenge } from "../src/localRpcTrust.ts";
import type { AccountListResult, AccountUpdateResult, ForkResult, RpcVerb, SpawnResult, ViewResult } from "../src/protocol.ts";
import { CLAUDEAI_CONNECTORS_ENV } from "../src/claudeConnectors.ts";
import { openCoreStore, type CoreStore } from "../../core/src/store.ts";
import type { AccountRow, BeeRow, ClaudeAiConnectorsView } from "../../core/src/types.ts";

const here = dirname(fileURLToPath(import.meta.url));
const FAKE_CLAUDE = join(here, "..", "..", "driver-hsr", "test-agent", "fake-claude.mjs");
const CLAUDE_DOC = JSON.stringify({ claudeAiOauth: { accessToken: "vault-token", refreshToken: "vault-refresh", expiresAt: 4102444800000 } });
const code = (expected: string) => (error: unknown) => toRpcError(error).code === expected;
const base = { send() {}, subscribeWatch() {}, alignWatch() {} };
const kernel: RpcConn = { ...base, ingress: "local_unix", claudeConnectorsAuthority: true, spawnServiceAuthority: true };
const operator: RpcConn = { ...base, ingress: "local_unix", localPeer: { uid: process.geteuid!(), pid: process.pid, processBirth: null } };
const champion = { version: 1, purpose: "champion", personalHome: true, homeEpoch: "home-1" } as const;

interface Internal {
  store: CoreStore;
  accounts: AccountsService;
  dispatch(verb: RpcVerb, params: Record<string, unknown>, conn: RpcConn): unknown;
  runtimeEnvOf(bee: BeeRow, spec: AgentSpecConfig, label: string): Record<string, string>;
  resolveSpawnSpec(beeId: string, generation?: number): { env?: Record<string, string>; args?: string[] };
  verifyClaudeConnectorsLogin(beeId: string, account: AccountRow): Promise<void>;
}

async function rig(opts: { platform?: "linux" | "darwin" } = {}) {
  const root = mkdtempSync(join(tmpdir(), "hb-claude-connectors-"));
  const vault = join(root, "vault");
  const homes = join(root, "homes");
  const work = join(root, "work");
  const machine = join(root, "machine");
  mkdirSync(work, { recursive: true });
  mkdirSync(join(machine, ".claude"), { recursive: true });
  writeFileSync(join(root, "config.json"), JSON.stringify({
    accounts: { vaultDir: vault, homesDir: homes, tmuxSocket: `hb-cc-${process.pid}-${Math.random().toString(36).slice(2, 8)}`, limitsRefreshMs: 0 },
    agents: { claude: { command: process.execPath, args: [FAKE_CLAUDE], adapter: "claude", env: { CLAUDE_TEST_SPEC: "1" } } },
  }));
  const cfg = loadNodeConfig(root);
  const store = openCoreStore(join(root, "core.sqlite3"), { ephemeral: true });
  const internal = new HiveDaemon(cfg) as unknown as Internal;
  internal.store = store;
  const provider = new Map<string, { accountUuid: string; organizationUuid: string | null }>();
  const credential = (token: string) => JSON.stringify({ claudeAiOauth: { accessToken: token, refreshToken: `${token}-refresh`, expiresAt: 4102444800000 } });
  const keychain = new Map<string, string>();
  const providerGate: { wait: Promise<void> | null } = { wait: null };
  const keychainGate: { wait: Promise<void> | null; readback: Promise<void> | null } = { wait: null, readback: null };
  let keychainUnavailable = false;
  internal.accounts = new AccountsService({
    store, cfg, log: () => {}, platform: opts.platform ?? "linux", env: { HOME: machine }, home: machine,
    fetchers: { claudeIdentity: async (token) => { if (providerGate.wait) await providerGate.wait; return provider.get(token) ?? null; } },
    keychainStateReader: async (home) => keychainUnavailable ? { status: "unavailable" } : keychain.has(home) ? { status: "present", raw: keychain.get(home)! } : { status: "absent" },
    keychainReader: async () => null, keychainRemover: async () => false,
    keychainWriter: async (home, raw) => {
      if (keychainGate.wait) await keychainGate.wait;
      keychain.set(home, raw);
      if (keychainGate.readback) await keychainGate.readback;
      return true;
    },
    gatewayMcpSeeder: async () => ({ status: "seeded", written: [] }),
  });
  const login = (id: string, accountUuid: string, token = `token-${id}-${accountUuid}`) => {
    mkdirSync(join(homes, id), { recursive: true });
    provider.set(token, { accountUuid, organizationUuid: "org-1" });
    writeFileSync(join(homes, id, ".credentials.json"), credential(token));
    writeFileSync(join(homes, id, ".claude.json"), JSON.stringify({ oauthAccount: { accountUuid, organizationUuid: "org-1" }, mcpServers: { local: { command: "local-mcp" } } }));
  };
  const verify = (id: string) => internal.accounts.verifyClaudeLoginIdentity(store.getAccount(id)!);
  const account = (id: string, harness = "claude") => {
    const row = store.createAccount({ id, harness, homePath: join(homes, id), label: id });
    mkdirSync(join(vault, harness, id), { recursive: true });
    writeFileSync(join(vault, harness, id, harness === "claude" ? ".credentials.json" : "auth.json"), harness === "claude" ? CLAUDE_DOC : "{}");
    if (harness === "claude") login(id, `uuid-${id}`);
    return row;
  };
  account("claude-me");
  account("claude-other");
  account("claude-lease");
  store.setAccountLease("claude-lease", { shareId: "share-lease", authorityNodeId: "authority", epoch: 2, expiresAt: 4_102_444_800_000, revokedAt: null, adoptedAt: null });
  account("codex-me", "codex");
  await verify("claude-me");
  await verify("claude-other");
  const call = <T>(verb: RpcVerb, params: Record<string, unknown>, conn: RpcConn = operator) => internal.dispatch(verb, params, conn) as T | Promise<T>;
  const spawn = async (name: string, extra: Record<string, unknown> = {}, conn: RpcConn = kernel) =>
    (await call<SpawnResult>("spawn", { name, agent: "claude", cwd: work, account: "claude-me", ...extra }, conn)).beeId;
  const env = (beeId: string) => internal.runtimeEnvOf(store.getBee(beeId)!, cfg.agents.claude!, "test")[CLAUDEAI_CONNECTORS_ENV];
  const launch = async (beeId: string) => {
    const bee = store.getBee(beeId)!;
    if (bee.account) await internal.verifyClaudeConnectorsLogin(beeId, store.getAccount(bee.account)!);
    const current = store.currentRuntime(beeId);
    const { generation } = current?.state === "booting" ? current : store.reviveBee(beeId);
    const spec = internal.resolveSpawnSpec(beeId, generation);
    store.updateRuntimeState(beeId, generation, "running", { pid: 1, pidStartedAt: 1 });
    return spec.env?.[CLAUDEAI_CONNECTORS_ENV];
  };
  const stop = (beeId: string) => store.updateRuntimeState(beeId, store.currentRuntime(beeId)!.generation, "stopped", { exitCause: "clean" });
  const view = async (beeId: string) => (await call<ViewResult>("view", { beeId })).view.claudeAiConnectors as ClaudeAiConnectorsView;
  let relogins = 0;
  const relogin = (id: string, loginIdentity: { accountUuid: string; organizationUuid: string | null } | null, opts: { verified?: boolean } = {}) => {
    const token = `relogin-${++relogins}`;
    if (loginIdentity) provider.set(token, loginIdentity);
    const raw = credential(token);
    writeFileSync(join(homes, id, ".credentials.json"), raw);
    const captured = internal.accounts.persistCredentialCapture(store.getAccount(id)!, ".credentials.json", raw, { ".credentials.json": raw }, opts.verified === false ? {} : { loginIdentity });
    assert.equal(captured.ok, true);
  };
  const setKeychainUnavailable = (value: boolean) => { keychainUnavailable = value; };
  return { root, cfg, homes, machine, vault, store, internal, provider, credential, keychain, providerGate, keychainGate, setKeychainUnavailable, call, spawn, env, launch, stop, view, login, relogin, verify, close() { store.close(); rmSync(root, { recursive: true, force: true }); } };
}

test("trust matrix over the real spawn, fork and launch paths", async () => {
  const r = await rig();
  try {
    const championBee = await r.spawn("champion", { claudeConnectorsAttestation: champion });
    assert.equal(r.env(championBee), undefined, "a verified personal Champion on a local login gets Claude's normal discovery");
    assert.equal(await r.launch(championBee), undefined);
    assert.deepEqual(await r.view(championBee), { allowed: true, reason: "allowed", pending: false });
    r.stop(championBee);
    assert.equal(await r.launch(championBee), undefined, "a scheduled wake (revive) of the same Champion stays allowed");

    const chat = await r.spawn("chat", { claudeConnectorsAttestation: { ...champion, purpose: "personal_chat" } });
    assert.equal(r.env(chat), "false", "a personal chat is off under 'champions'");
    assert.equal((await r.view(chat)).reason, "off_worker");
    await r.call("account.setClaudeAiConnectors", { id: "claude-me", scope: "personal" }, kernel);
    assert.equal(r.env(chat), undefined, "allowed under 'personal'");
    await r.call("account.setClaudeAiConnectors", { id: "claude-me", scope: "champions" }, kernel);

    const worker = await r.spawn("worker", { claudeConnectorsAttestation: { ...champion, purpose: "worker" }, env: { [CLAUDEAI_CONNECTORS_ENV]: "true" } });
    assert.equal(r.env(worker), "false", "a forged bee env opt-in on a worker is clamped");
    assert.equal((await r.view(worker)).reason, "off_worker");

    const raw = await r.spawn("raw", { env: { [CLAUDEAI_CONNECTORS_ENV]: "true" } }, operator);
    assert.equal(r.env(raw), "false", "an unattested raw spawn is off");
    assert.equal((await r.view(raw)).reason, "off_unattested");

    const shared = await r.spawn("shared", { claudeConnectorsAttestation: { ...champion, personalHome: false } });
    assert.equal((await r.view(shared)).reason, "off_shared_home");
    assert.equal(r.env(shared), "false");

    const leased = await r.spawn("leased", { account: "claude-lease", claudeConnectorsAttestation: champion, env: { [CLAUDEAI_CONNECTORS_ENV]: "true" } });
    assert.equal(r.env(leased), "false", "a leased login is hard-locked off even with a Champion attestation and a forged opt-in");
    assert.equal((await r.view(leased)).reason, "off_leased");

    const optedOut = await r.spawn("opted-out", { claudeConnectorsAttestation: champion, env: { [CLAUDEAI_CONNECTORS_ENV]: "0" } });
    assert.equal(r.env(optedOut), "false", "an explicit opt-out on an allowed Champion is respected");
    assert.equal((await r.view(optedOut)).reason, "off_explicit");

    r.store.recordProviderSessionId(championBee, "session-1");
    const fork = await r.call<ForkResult>("bee.fork", { beeId: championBee, name: "champion-fork" });
    assert.equal(r.store.claudeConnectorsGrant(fork.beeId), null, "a fork never inherits the grant");
    assert.equal(r.env(fork.beeId), "false");
    assert.equal((await r.view(fork.beeId)).reason, "off_unattested");

    const child = await r.spawn("child", { claudeConnectorsAttestation: champion }, operator).catch((error: unknown) => error);
    assert.ok(code("caller_not_trusted")(child), "an attestation without the kernel authority is refused");
    const spec = r.internal.resolveSpawnSpec(championBee);
    assert.ok(spec.args?.includes(FAKE_CLAUDE), "the launch keeps its own argv (local MCPs and --mcp-config untouched)");
  } finally { r.close(); }
});

test("rotation to a leased or off login re-evaluates on the next launch and shows pending while running", async () => {
  const r = await rig();
  try {
    const bee = await r.spawn("champion", { claudeConnectorsAttestation: champion });
    assert.equal(await r.launch(bee), undefined);
    assert.deepEqual(await r.view(bee), { allowed: true, reason: "allowed", pending: false });

    r.store.setBeeAccount(bee, "claude-lease");
    assert.deepEqual(await r.view(bee), { allowed: false, reason: "off_leased", pending: true }, "applies after this turn");
    r.stop(bee);
    assert.equal(await r.launch(bee), "false");
    assert.deepEqual(await r.view(bee), { allowed: false, reason: "off_leased", pending: false });

    r.store.setBeeAccount(bee, "claude-other");
    assert.deepEqual(await r.view(bee), { allowed: true, reason: "allowed", pending: true }, "another local login is checked against its own scope");
    r.stop(bee);
    assert.equal(await r.launch(bee), undefined);
    await r.call("account.setClaudeAiConnectors", { id: "claude-other", scope: "off" }, kernel);
    assert.deepEqual(await r.view(bee), { allowed: false, reason: "off_account", pending: true });
    r.stop(bee);
    assert.equal(await r.launch(bee), "false");
  } finally { r.close(); }
});

test("a new login under the same account id loses the grant until re-attested", async () => {
  const r = await rig();
  try {
    const bee = await r.spawn("champion", { claudeConnectorsAttestation: champion });
    assert.match(r.store.claudeConnectorsGrant(bee)!.identities["claude-me"] ?? "", /^claude1:[0-9a-f]{32}$/);
    assert.equal(JSON.stringify(r.store.claudeConnectorsGrant(bee)).includes("uuid-claude-me"), false, "the raw login identity is never stored");
    assert.equal(await r.launch(bee), undefined);
    r.login("claude-me", "uuid-someone-else");
    assert.equal(r.env(bee), "false");
    assert.deepEqual(await r.view(bee), { allowed: false, reason: "off_unattested", pending: true });
    const reattested = await r.call<{ outcome: string; claudeAiConnectors: ClaudeAiConnectorsView }>("bee.reconfigure", { beeId: bee, claudeConnectorsAttestation: champion, idempotencyKey: "re-attest" }, kernel);
    assert.deepEqual(reattested.claudeAiConnectors, { allowed: true, reason: "allowed", pending: false });
    assert.equal(r.env(bee), undefined);
  } finally { r.close(); }
});

test("bee.reconfigure re-attests or revokes; only the kernel may", async () => {
  const r = await rig();
  try {
    const bee = await r.spawn("existing", {}, operator);
    assert.equal(await r.launch(bee), "false");
    assert.deepEqual(await r.view(bee), { allowed: false, reason: "off_unattested", pending: false });
    await assert.rejects(async () => r.call("bee.reconfigure", { beeId: bee, claudeConnectorsAttestation: champion }), code("caller_not_trusted"));
    assert.equal(r.store.claudeConnectorsGrant(bee), null);

    const upgraded = await r.call<{ outcome: string; commandId?: number; claudeAiConnectors: ClaudeAiConnectorsView }>("bee.reconfigure", { beeId: bee, claudeConnectorsAttestation: champion, idempotencyKey: "upgrade" }, kernel);
    assert.equal(upgraded.outcome, "queued", "a live runtime restarts at idle to pick up the grant");
    assert.deepEqual(upgraded.claudeAiConnectors, { allowed: true, reason: "allowed", pending: true });
    const replay = await r.call<{ deduped?: boolean }>("bee.reconfigure", { beeId: bee, claudeConnectorsAttestation: champion, idempotencyKey: "upgrade" }, kernel);
    assert.equal(replay.deduped, true);
    r.stop(bee);
    assert.equal(await r.launch(bee), undefined);
    assert.deepEqual(await r.view(bee), { allowed: true, reason: "allowed", pending: false });

    const same = await r.call<{ outcome: string }>("bee.reconfigure", { beeId: bee, claudeConnectorsAttestation: champion }, kernel);
    assert.equal(same.outcome, "unchanged");
    const revoked = await r.call<{ outcome: string; claudeAiConnectors: ClaudeAiConnectorsView }>("bee.reconfigure", { beeId: bee, claudeConnectorsAttestation: null }, kernel);
    assert.equal(revoked.outcome, "queued");
    assert.deepEqual(revoked.claudeAiConnectors, { allowed: false, reason: "off_unattested", pending: true });
    assert.equal(r.store.claudeConnectorsGrant(bee), null);
    r.stop(bee);
    const stopped = await r.call<{ outcome: string }>("bee.reconfigure", { beeId: bee, claudeConnectorsAttestation: champion }, kernel);
    assert.equal(stopped.outcome, "recorded", "a stopped bee records the grant for its next launch");
  } finally { r.close(); }
});

test("account.setClaudeAiConnectors: scopes, idempotency, refusals and projection", async () => {
  const r = await rig();
  try {
    const list = async () => Object.fromEntries((await r.call<AccountListResult>("account.list", {})).accounts.map((a) => [a.id, a.claudeAiConnectors]));
    assert.deepEqual(await list(), { "claude-me": "champions", "claude-other": "champions", "claude-lease": "off", "codex-me": "off" });
    const seq = r.store.auditRows(0, 10_000).length;
    const off = await r.call<AccountUpdateResult>("account.setClaudeAiConnectors", { id: "claude-me", scope: "off", idempotencyKey: "scope-1" }, kernel);
    assert.equal(off.applied, true);
    assert.equal(off.account.claudeAiConnectors, "off");
    const replay = await r.call<AccountUpdateResult>("account.setClaudeAiConnectors", { id: "claude-me", scope: "off", idempotencyKey: "scope-1" }, kernel);
    assert.equal(replay.deduped, true);
    assert.equal((await r.call<AccountUpdateResult>("account.setClaudeAiConnectors", { id: "claude-me", scope: "off" }, kernel)).applied, false);
    const puts = r.store.auditRows(0, 10_000).slice(seq).filter((row) => row.kind === "account.put");
    assert.equal(puts.length, 1, "one account.put per effective change");
    assert.equal((puts[0]!.payload.account as { claudeAiConnectors: string }).claudeAiConnectors, "off");
    assert.equal((await r.call<AccountUpdateResult>("account.setClaudeAiConnectors", { id: "claude-me", scope: "personal" }, kernel)).account.claudeAiConnectors, "personal");
    assert.equal((await r.call<AccountUpdateResult>("account.setClaudeAiConnectors", { id: "claude-other", scope: "champions" }, kernel)).applied, false, "the default is already champions");
    assert.equal((await list())["claude-me"], "personal");
    await assert.rejects(async () => r.call("account.setClaudeAiConnectors", { id: "claude-lease", scope: "personal" }, kernel), code("account_leased"));
    await assert.rejects(async () => r.call("account.setClaudeAiConnectors", { id: "codex-me", scope: "champions" }, kernel), code("invalid_request"));
    await assert.rejects(async () => r.call("account.setClaudeAiConnectors", { id: "claude-me", scope: "everyone" }, kernel), code("invalid_request"));
    await assert.rejects(async () => r.call("account.setClaudeAiConnectors", { id: "claude-missing", scope: "off" }, kernel), code("account_not_found"));
  } finally { r.close(); }
});

test("bee.handoff carries a kernel attestation in its request hash", async () => {
  const r = await rig();
  try {
    const bee = await r.spawn("handoff", {}, operator);
    await assert.rejects(async () => r.call("bee.handoff", { beeId: bee, idempotencyKey: "h1", expected: { generation: 1 }, target: { agent: "claude", account: "claude-me" }, claudeConnectorsAttestation: champion }), code("caller_not_trusted"));
    const admitted = await r.call<{ id: string }>("bee.handoff", { beeId: bee, idempotencyKey: "h1", expected: { generation: 1 }, target: { agent: "claude", account: "claude-me" }, claudeConnectorsAttestation: champion }, kernel);
    assert.equal(r.store.claudeConnectorsGrantAfterHandoff(admitted.id)?.purpose, "champion");
    await assert.rejects(async () => r.call("bee.handoff", { beeId: bee, idempotencyKey: "h1", expected: { generation: 1 }, target: { agent: "claude", account: "claude-me" } }, kernel), code("idempotency_conflict"));
  } finally { r.close(); }
});

for (const enabled of [false, true]) test(`attestations require the registered direct local authority, trust=${enabled}`, async () => {
  const root = mkdtempSync(join(tmpdir(), "hb-cc-rpc-"));
  const socketPath = relative(process.cwd(), join(root, "rpc.sock"));
  const keyFile = join(root, "private", "key");
  const peers = {
    status: { state: "ready" },
    connect: () => ({ state: "verified", peer: { uid: process.geteuid!(), pid: process.pid, processBirth: "fixture-birth" }, current: () => true, close() {} }),
    close() {},
  } as unknown as PeerCredentials;
  const seen: Array<{ verb: string; authority: boolean }> = [];
  const server = new RpcServer({ socketPath, dataDir: root, peerCredentials: peers, localTrust: { requireObservationCaller: enabled, registrationKeyFile: keyFile }, log: () => {},
    dispatch: (verb, _params, conn) => { seen.push({ verb, authority: conn.claudeConnectorsAuthority === true }); return { ok: true }; } });
  const clients: RpcClient[] = [];
  const attested = { claudeConnectorsAttestation: champion };
  try {
    await server.listen();
    const c = await RpcClient.connect(socketPath); clients.push(c);
    assert.equal(c.capabilities.includes("claude.connectors.v1"), enabled);
    for (const verb of ["spawn", "bee.handoff", "bee.reconfigure"] as const) await assert.rejects(c.request(verb, attested), code("caller_not_trusted"));
    await assert.rejects(c.request("account.setClaudeAiConnectors", { id: "claude-me", scope: "personal" }), code("caller_not_trusted"), "an unregistered local caller cannot change a scope");
    assert.equal(seen.some((call) => call.verb === "account.setClaudeAiConnectors"), false);
    await c.request("spawn", { name: "plain" });
    assert.deepEqual(seen.at(-1), { verb: "spawn", authority: false });
    if (!enabled) return;
    const challenge = await c.request<LocalTrustChallenge>("rpc.localTrust.challenge");
    const key = readFileSync(keyFile);
    const token = createHmac("sha256", key).update(localTrustMessage(challenge)).digest("hex"); key.fill(0);
    await c.request("rpc.localTrust.register", { pid: process.pid, challengeId: challenge.challengeId, token });
    for (const verb of ["spawn", "bee.handoff", "bee.reconfigure"] as const) {
      await c.request(verb, attested);
      assert.deepEqual(seen.at(-1), { verb, authority: true });
      await assert.rejects(c.request(verb, attested, 1000, { sessionPrincipal: { beeId: "child-of" } } as never), code("caller_not_trusted"));
    }
    const scope = { id: "claude-me", scope: "personal" };
    await c.request("account.setClaudeAiConnectors", scope);
    assert.deepEqual(seen.at(-1), { verb: "account.setClaudeAiConnectors", authority: true });
    await assert.rejects(c.request("account.setClaudeAiConnectors", scope, 1000, { sessionPrincipal: { beeId: "child-of" } } as never), code("caller_not_trusted"));
    await assert.rejects(c.request("send", { beeId: "x", body: "y", ...attested }), code("invalid_request"));
    await assert.rejects(c.request("bee.fork", { beeId: "x", ...attested }), code("invalid_request"));
    for (const lane of ["remote", "node_relay"] as const) {
      const relay = await RpcClient.connect(socketPath, 1000, lane); clients.push(relay);
      await assert.rejects(relay.request("spawn", attested), code("caller_not_trusted"));
      await assert.rejects(relay.request("account.setClaudeAiConnectors", { id: "claude-me", scope: "off" }), code("caller_not_trusted"));
    }
    peers.status.state = "peer_credentials_unavailable";
    assert.equal(server.capabilities.includes("claude.connectors.v1"), false);
  } finally { for (const client of clients) client.close(); await server.close(); rmSync(root, { recursive: true, force: true }); }
});

test("review 1: a replacement login binds to the identity it verified, not a stale .claude.json", async () => {
  const r = await rig();
  try {
    const bee = await r.spawn("champion", { claudeConnectorsAttestation: champion });
    assert.equal(await r.launch(bee), undefined);
    r.relogin("claude-me", { accountUuid: "uuid-replacement", organizationUuid: "org-1" });
    assert.equal(r.env(bee), "false", "the home's .claude.json still names the old login; the verified login is new");
    assert.deepEqual(await r.view(bee), { allowed: false, reason: "off_unattested", pending: true });
    await r.call("bee.reconfigure", { beeId: bee, claudeConnectorsAttestation: champion }, kernel);
    assert.equal(r.env(bee), undefined, "re-attesting accepts the new login");
    r.relogin("claude-me", null);
    assert.equal(r.env(bee), "false", "a login whose identity is unknown is denied");
    await r.call("bee.reconfigure", { beeId: bee, claudeConnectorsAttestation: champion }, kernel);
    assert.equal(r.env(bee), "false", "and stays denied after re-attesting");
    assert.equal((await r.view(bee)).reason, "off_unattested");
    r.relogin("claude-me", { accountUuid: "uuid-replacement", organizationUuid: "org-1" });
    assert.equal(r.env(bee), undefined, "the attested login is back");
  } finally { r.close(); }
});

test("review 1: an unknown login identity is denied without a pin; native logins are bound to their verified credential", async () => {
  const r = await rig();
  try {
    r.store.createAccount({ id: "claude-blank", harness: "claude", homePath: join(r.homes, "claude-blank"), label: "blank" });
    mkdirSync(join(r.homes, "claude-blank"), { recursive: true });
    writeFileSync(join(r.homes, "claude-blank", ".credentials.json"), CLAUDE_DOC);
    const blank = await r.spawn("blank", { account: "claude-blank", claudeConnectorsAttestation: champion });
    assert.deepEqual(r.store.claudeConnectorsGrant(blank)!.identities, {});
    assert.equal(r.env(blank), "false");
    assert.equal((await r.view(blank)).reason, "off_unattested");

    const nativeLogin = (token: string, accountUuid: string) => {
      r.provider.set(token, { accountUuid, organizationUuid: "org-1" });
      writeFileSync(join(r.machine, ".claude", ".credentials.json"), r.credential(token));
    };
    nativeLogin("token-native", "uuid-native");
    writeFileSync(join(r.machine, ".claude.json"), JSON.stringify({ oauthAccount: { accountUuid: "uuid-native", organizationUuid: "org-1" } }));
    r.store.createAccount({ id: "claude-native", harness: "claude", homePath: join(r.machine, ".claude"), label: "native", native: true });
    const native = await r.spawn("native", { account: "claude-native", claudeConnectorsAttestation: champion });
    assert.match(r.store.claudeConnectorsGrant(native)!.identities["claude-native"] ?? "", /^claude1:/, "the native login is pinned from its verified credential");
    assert.equal(r.env(native), undefined);
    assert.equal(await r.launch(native), undefined);
    nativeLogin("token-native-b", "uuid-native-b");
    assert.equal(r.env(native), "false", "round 3 #2: a replaced native credential is unverified, whatever ~/.claude.json still says");
    assert.equal((await r.view(native)).reason, "off_unattested");
    r.stop(native);
    assert.equal(await r.launch(native), "false", "and verifies as another login than the pinned one");
  } finally { r.close(); }
});

test("review 2: re-attesting one account keeps the pins of the others", async () => {
  const r = await rig();
  try {
    const bee = await r.spawn("champion", { claudeConnectorsAttestation: champion });
    assert.equal(await r.launch(bee), undefined);
    r.stop(bee);
    r.store.setBeeAccount(bee, "claude-other");
    assert.equal(await r.launch(bee), undefined, "first launch on B pins B");
    r.stop(bee);
    r.store.setBeeAccount(bee, "claude-me");
    await r.call("bee.reconfigure", { beeId: bee, claudeConnectorsAttestation: champion }, kernel);
    assert.deepEqual(Object.keys(r.store.claudeConnectorsGrant(bee)!.identities).sort(), ["claude-me", "claude-other"]);
    r.login("claude-other", "uuid-replaced-b");
    r.store.setBeeAccount(bee, "claude-other");
    assert.equal(await r.launch(bee), "false", "a replaced B is denied on swap");
    assert.equal((await r.view(bee)).reason, "off_unattested");
  } finally { r.close(); }
});

test("review 3: a handoff's attestation waits for the switch and a failed handoff discards it", async () => {
  const r = await rig();
  try {
    const bee = await r.spawn("source", {}, operator);
    assert.equal(await r.launch(bee), "false");
    const admitted = await r.call<{ id: string }>("bee.handoff", { beeId: bee, idempotencyKey: "h-fail", expected: { generation: 1 }, target: { agent: "claude", account: "claude-me" }, claudeConnectorsAttestation: champion }, kernel);
    assert.equal(r.store.claudeConnectorsGrant(bee), null, "admission changes nothing on the source");
    assert.equal(r.env(bee), "false");
    assert.deepEqual(await r.view(bee), { allowed: true, reason: "allowed", pending: true }, "the view shows what the target will launch with");
    r.store.failBeeHandoff(admitted.id, { stage: "validate", code: "test", detail: "pre-switch failure" });
    assert.equal(r.store.claudeConnectorsGrant(bee), null, "a pre-switch failure discards the staged attestation");
    assert.equal(r.env(bee), "false");
    assert.deepEqual(await r.view(bee), { allowed: false, reason: "off_unattested", pending: false });

    const next = await r.call<{ id: string }>("bee.handoff", { beeId: bee, idempotencyKey: "h-ok", expected: { generation: 1 }, target: { agent: "claude", account: "claude-me" }, claudeConnectorsAttestation: champion }, kernel);
    r.stop(bee);
    r.store.setBeeHandoffPhase(next.id, "summarizing");
    r.store.switchBeeHandoff(next.id, null);
    assert.equal(r.store.claudeConnectorsGrant(bee)?.purpose, "champion", "the switch installs it");
    assert.equal(await r.launch(bee), undefined);
  } finally { r.close(); }
});

test("review 3: a queued handoff to a leased login shows the target decision as pending", async () => {
  const r = await rig();
  try {
    const bee = await r.spawn("champion", { claudeConnectorsAttestation: champion });
    assert.equal(await r.launch(bee), undefined);
    await r.call("bee.handoff", { beeId: bee, idempotencyKey: "h-lease", expected: { generation: 1 }, target: { agent: "claude", account: "claude-lease" } }, kernel);
    assert.deepEqual(await r.view(bee), { allowed: false, reason: "off_leased", pending: true });
  } finally { r.close(); }
});

test("review 4: only the registered direct operator authority may change a scope", async () => {
  const r = await rig();
  try {
    for (const conn of [operator, { ...operator, authenticatedBeeId: "child" }, { ...base, ingress: "remote" }] as RpcConn[]) {
      await assert.rejects(async () => r.call("account.setClaudeAiConnectors", { id: "claude-me", scope: "personal" }, conn), code("caller_not_trusted"));
    }
    assert.equal(r.store.getAccount("claude-me")!.claudeAiConnectors, "champions");
  } finally { r.close(); }
});

test("review 5: malformed env names are refused at admission and dropped at launch", async () => {
  const r = await rig();
  try {
    const forged = { [`${CLAUDEAI_CONNECTORS_ENV}=true`]: "x" };
    await assert.rejects(async () => r.spawn("forged", { env: forged }, operator), code("invalid_request"));
    const bee = await r.spawn("stored", {}, operator);
    r.store.setBeeEnv(bee, { ...r.store.getBee(bee)!.env, ...forged, "": "empty" });
    const env = r.internal.resolveSpawnSpec(bee, r.store.currentRuntime(bee)!.generation).env!;
    assert.deepEqual(Object.keys(env).filter((name) => name.length === 0 || name.includes("=")), []);
    assert.equal(env[CLAUDEAI_CONNECTORS_ENV], "false");
    assert.deepEqual(Object.keys(r.internal.runtimeEnvOf(r.store.getBee(bee)!, r.cfg.agents.claude!, "test")).filter((name) => name.includes("=")), []);
  } finally { r.close(); }
});

test("review 6: a live Claude generation with no launch record is pending until it relaunches", async () => {
  const r = await rig();
  try {
    const adopted = await r.spawn("adopted", { env: { [CLAUDEAI_CONNECTORS_ENV]: "true" } }, operator);
    r.store.updateRuntimeState(adopted, 1, "running", { pid: 1, pidStartedAt: 1 });
    assert.deepEqual(await r.view(adopted), { allowed: false, reason: "off_unattested", pending: true });

    const champ = await r.spawn("champion", { claudeConnectorsAttestation: champion });
    r.store.updateRuntimeState(champ, 1, "running", { pid: 1, pidStartedAt: 1 });
    const revoked = await r.call<{ outcome: string; claudeAiConnectors: ClaudeAiConnectorsView }>("bee.reconfigure", { beeId: champ, claudeConnectorsAttestation: null }, kernel);
    assert.equal(revoked.outcome, "queued", "revocation restarts an unknown live launch");
    assert.deepEqual(revoked.claudeAiConnectors, { allowed: false, reason: "off_unattested", pending: true });
  } finally { r.close(); }
});

test("round 2 #1: account.capture after a verified replacement cannot re-record the old login from a stale .claude.json", async () => {
  const r = await rig();
  try {
    const bee = await r.spawn("champion", { claudeConnectorsAttestation: champion });
    assert.equal(await r.launch(bee), undefined);
    r.relogin("claude-me", { accountUuid: "uuid-replacement", organizationUuid: "org-1" });
    r.stop(bee);
    assert.equal(await r.launch(bee), "false", "the verified replacement is denied under the old pin");
    await r.call("account.capture", { id: "claude-me", replaceAccount: true });
    assert.equal(r.env(bee), "false", "the capture verifies nothing: .claude.json still names the old login");
    r.stop(bee);
    assert.equal(await r.launch(bee), "false", "the provider names the captured credential's login");
    assert.equal((await r.view(bee)).reason, "off_unattested");
  } finally { r.close(); }
});

test("round 2 #2: a replaced, restored or legacy-captured credential is unverified until the provider names it", async () => {
  const r = await rig();
  try {
    r.relogin("claude-me", { accountUuid: "uuid-claude-me", organizationUuid: "org-1" });
    const bee = await r.spawn("champion", { claudeConnectorsAttestation: champion });
    assert.equal(await r.launch(bee), undefined);
    r.login("claude-me", "uuid-claude-me", "token-refreshed");
    r.stop(bee);
    assert.equal(await r.launch(bee), undefined, "a token refresh of the same login keeps connectors");

    const revision = () => r.internal.accounts.credentialRevision(r.store.getAccount("claude-me")!);
    const before = revision();
    r.login("claude-me", "uuid-b");
    assert.notEqual(revision(), before, "both home files replaced: account.credentialsRestored reports this new revision");
    assert.equal(r.env(bee), "false", "a new credential revision is unverified");
    assert.deepEqual(await r.view(bee), { allowed: false, reason: "off_unattested", pending: true });
    r.stop(bee);
    assert.equal(await r.launch(bee), "false", "verified as another login than the pinned one");

    r.store.createAccount({ id: "claude-legacy", harness: "claude", homePath: join(r.homes, "claude-legacy"), label: "legacy" });
    r.login("claude-legacy", "uuid-legacy");
    const legacy = await r.spawn("legacy", { account: "claude-legacy", claudeConnectorsAttestation: champion });
    assert.equal(await r.launch(legacy), undefined);
    r.provider.set("token-legacy-b", { accountUuid: "uuid-legacy-b", organizationUuid: "org-1" });
    writeFileSync(join(r.homes, "claude-legacy", ".credentials.json"), r.credential("token-legacy-b"));
    assert.equal(r.env(legacy), "false", "an older runtime installed another login under the stale .claude.json");
    r.stop(legacy);
    assert.equal(await r.launch(legacy), "false");
  } finally { r.close(); }
});

test("round 2 #3: revoking during a queued handoff also revokes its staged attestation", async () => {
  const r = await rig();
  try {
    const bee = await r.spawn("source", {}, operator);
    assert.equal(await r.launch(bee), "false");
    const queued = await r.call<{ id: string }>("bee.handoff", { beeId: bee, idempotencyKey: "h-staged", expected: { generation: 1 }, target: { agent: "claude", account: "claude-me" }, claudeConnectorsAttestation: champion }, kernel);
    assert.deepEqual(await r.view(bee), { allowed: true, reason: "allowed", pending: true });
    const revoked = await r.call<{ outcome: string; claudeAiConnectors: ClaudeAiConnectorsView }>("bee.reconfigure", { beeId: bee, claudeConnectorsAttestation: null }, kernel);
    assert.equal(revoked.outcome, "recorded");
    assert.deepEqual(revoked.claudeAiConnectors, { allowed: false, reason: "off_unattested", pending: false });
    r.stop(bee);
    r.store.setBeeHandoffPhase(queued.id, "summarizing");
    r.store.switchBeeHandoff(queued.id, null);
    assert.equal(r.store.claudeConnectorsGrant(bee), null, "the switch does not restore a revoked grant");
    assert.equal(await r.launch(bee), "false");

    const other = await r.spawn("other", {}, operator);
    assert.equal(await r.launch(other), "false");
    await r.call("bee.handoff", { beeId: other, idempotencyKey: "h-staged-2", expected: { generation: 1 }, target: { agent: "claude", account: "claude-me" }, claudeConnectorsAttestation: champion }, kernel);
    await assert.rejects(async () => r.call("bee.reconfigure", { beeId: other, claudeConnectorsAttestation: champion }, kernel), code("handoff_in_progress"), "a competing attestation is refused before it is acknowledged");
  } finally { r.close(); }
});

test("round 3 #1: on macOS the Keychain item a runtime reads is what gets verified", async () => {
  const r = await rig({ platform: "darwin" });
  try {
    const home = join(r.homes, "claude-me");
    r.provider.set("keychain-a", { accountUuid: "uuid-claude-me", organizationUuid: "org-1" });
    r.keychain.set(home, r.credential("keychain-a"));
    const bee = await r.spawn("champion", { claudeConnectorsAttestation: champion });
    assert.equal(await r.launch(bee), undefined);
    r.provider.set("keychain-b", { accountUuid: "uuid-b", organizationUuid: "org-1" });
    r.keychain.set(home, r.credential("keychain-b"));
    await r.call("account.capture", { id: "claude-me", replaceAccount: true });
    r.stop(bee);
    assert.equal(await r.launch(bee), "false", "the home .credentials.json still names A; the Keychain login B is what runs");
    assert.equal((await r.view(bee)).reason, "off_unattested");
    r.keychain.set(home, r.credential("keychain-a"));
    r.stop(bee);
    assert.equal(await r.launch(bee), undefined, "A is back in the Keychain");
    r.setKeychainUnavailable(true);
    r.stop(bee);
    assert.equal(await r.launch(bee), "false", "a Keychain that cannot be read is not established");
  } finally { r.close(); }
});

test("round 3 #3: a login records its identity against the exact bytes it verified", async () => {
  const r = await rig();
  try {
    const bee = await r.spawn("champion", { claudeConnectorsAttestation: champion });
    assert.equal(await r.launch(bee), undefined);
    const verifiedBytes = r.credential("oauth-a");
    r.provider.set("oauth-a", { accountUuid: "uuid-claude-me", organizationUuid: "org-1" });
    r.provider.set("raced-b", { accountUuid: "uuid-b", organizationUuid: "org-1" });
    writeFileSync(join(r.homes, "claude-me", ".credentials.json"), r.credential("raced-b"));
    const captured = r.internal.accounts.persistCredentialCapture(r.store.getAccount("claude-me")!, ".credentials.json", verifiedBytes, { ".credentials.json": verifiedBytes }, { loginIdentity: { accountUuid: "uuid-claude-me", organizationUuid: "org-1" } });
    assert.equal(captured.ok, true);
    assert.equal(r.env(bee), "false", "the home was replaced while the login was publishing: its bytes are not the verified ones");
    r.stop(bee);
    assert.equal(await r.launch(bee), "false");
  } finally { r.close(); }
});

test("round 3 #4: an attestation waiting on the provider never lands after a later revocation", async () => {
  const r = await rig();
  try {
    const bee = await r.spawn("champion", { claudeConnectorsAttestation: champion });
    assert.equal(await r.launch(bee), undefined);
    r.login("claude-me", "uuid-claude-me", "token-rotated");
    let release!: () => void;
    r.providerGate.wait = new Promise((resolve) => { release = resolve; });
    const attest = r.call<{ outcome: string }>("bee.reconfigure", { beeId: bee, claudeConnectorsAttestation: champion }, kernel);
    const revoke = r.call<{ outcome: string }>("bee.reconfigure", { beeId: bee, claudeConnectorsAttestation: null }, kernel);
    await new Promise((resolve) => setImmediate(resolve));
    r.providerGate.wait = null;
    release();
    await attest;
    await revoke;
    assert.equal(r.store.claudeConnectorsGrant(bee), null, "the later revocation wins");
    assert.equal(r.env(bee), "false");
  } finally { r.close(); }
});

test("round 3 #5: a staged revocation also refuses a competing attestation", async () => {
  const r = await rig();
  try {
    const bee = await r.spawn("champion", { claudeConnectorsAttestation: champion });
    assert.equal(await r.launch(bee), undefined);
    await r.call("bee.handoff", { beeId: bee, idempotencyKey: "h-revoke", expected: { generation: 1 }, target: { agent: "claude", account: "claude-me" }, claudeConnectorsAttestation: null }, kernel);
    await assert.rejects(async () => r.call("bee.reconfigure", { beeId: bee, claudeConnectorsAttestation: champion }, kernel), code("handoff_in_progress"));
    assert.deepEqual(await r.view(bee), { allowed: false, reason: "off_unattested", pending: true });
  } finally { r.close(); }
});

const gate = () => { let release!: () => void; const wait = new Promise<void>((resolve) => { release = resolve; }); return { wait, release }; };
const tick = () => new Promise((resolve) => setImmediate(resolve));

test("round 4 #1: a handoff cannot slip between a re-attestation's verification and its commit", async () => {
  const r = await rig();
  try {
    const bee = await r.spawn("champion", { claudeConnectorsAttestation: champion });
    assert.equal(await r.launch(bee), undefined);
    r.login("claude-me", "uuid-claude-me", "token-rotated");
    const provider = gate();
    r.providerGate.wait = provider.wait;
    const attest = Promise.resolve(r.call("bee.reconfigure", { beeId: bee, claudeConnectorsAttestation: champion }, kernel));
    const handoff = Promise.resolve(r.call<{ id: string }>("bee.handoff", { beeId: bee, idempotencyKey: "h-race", expected: { generation: 1 }, target: { agent: "claude", account: "claude-other" }, claudeConnectorsAttestation: null }, kernel));
    await tick();
    const switchHandoff = () => {
      const active = r.store.getBee(bee)!.activeHandoffId;
      if (!active || r.store.getBeeHandoff(active)!.targetGeneration !== null) return;
      if (r.store.currentRuntime(bee)!.state !== "stopped") r.stop(bee);
      r.store.setBeeHandoffPhase(active, "summarizing");
      r.store.switchBeeHandoff(active, null);
    };
    switchHandoff();
    r.providerGate.wait = null;
    provider.release();
    await Promise.allSettled([attest, handoff]);
    switchHandoff();
    assert.equal(r.store.getBee(bee)!.account, "claude-other");
    assert.equal(r.store.claudeConnectorsGrant(bee), null, "the handoff's revocation is the last word");
    assert.equal(await r.launch(bee), "false");
  } finally { r.close(); }
});

test("round 4 #2: verification waits for the Keychain seed of an empty-home activation", async () => {
  const r = await rig({ platform: "darwin" });
  try {
    const home = join(r.homes, "claude-me");
    r.provider.set("keychain-a", { accountUuid: "uuid-claude-me", organizationUuid: "org-1" });
    r.keychain.set(home, r.credential("keychain-a"));
    const bee = await r.spawn("champion", { claudeConnectorsAttestation: champion });
    assert.equal(await r.launch(bee), undefined);
    r.stop(bee);
    r.provider.set("vault-b", { accountUuid: "uuid-b", organizationUuid: "org-1" });
    writeFileSync(join(r.vault, "claude", "claude-me", ".credentials.json"), r.credential("vault-b"));
    rmSync(home, { recursive: true, force: true });
    const seed = gate();
    r.keychainGate.wait = seed.wait;
    const account = r.store.getAccount("claude-me")!;
    await r.internal.accounts.activateForSpawn(account, { cwd: r.root });
    assert.equal(r.env(bee), "false", "the seed is still writing the vault login into the Keychain");
    const verified = r.internal.verifyClaudeConnectorsLogin(bee, account);
    await tick();
    r.keychainGate.wait = null;
    seed.release();
    await verified;
    assert.equal(r.keychain.get(home), r.credential("vault-b"));
    assert.equal(await r.launch(bee), "false", "the seeded Keychain login is B, not the pinned A");
  } finally { r.close(); }
});

test("round 4 #3: view re-reads the Keychain instead of trusting a stale read", async () => {
  const r = await rig({ platform: "darwin" });
  try {
    const home = join(r.homes, "claude-me");
    r.provider.set("keychain-a", { accountUuid: "uuid-claude-me", organizationUuid: "org-1" });
    r.keychain.set(home, r.credential("keychain-a"));
    const bee = await r.spawn("champion", { claudeConnectorsAttestation: champion });
    assert.equal(await r.launch(bee), undefined);
    assert.deepEqual(await r.view(bee), { allowed: true, reason: "allowed", pending: false });
    r.keychain.set(home, r.credential("keychain-b"));
    for (let read = 0; read < 2; read++) {
      assert.deepEqual(await r.view(bee), { allowed: false, reason: "off_unattested", pending: true }, "a Keychain-only switch shows on the next view");
    }
  } finally { r.close(); }
});

test("round 5 #1: nothing read while Honeybee is writing the Keychain is believed", async () => {
  const r = await rig({ platform: "darwin" });
  try {
    const home = join(r.homes, "claude-me");
    r.provider.set("keychain-a", { accountUuid: "uuid-claude-me", organizationUuid: "org-1" });
    r.keychain.set(home, r.credential("keychain-a"));
    const bee = await r.spawn("champion", { claudeConnectorsAttestation: champion });
    assert.equal(await r.launch(bee), undefined);
    r.stop(bee);
    r.provider.set("keychain-b", { accountUuid: "uuid-b", organizationUuid: "org-1" });
    const land = gate();
    const readback = gate();
    r.keychainGate.wait = land.wait;
    r.keychainGate.readback = readback.wait;
    const account = r.store.getAccount("claude-me")!;
    const write = r.internal.accounts.writeClaudeKeychain(account, r.credential("keychain-b"));
    const refresh = r.internal.accounts.refreshClaudeEffectiveCredential(account);
    await tick();
    assert.equal(r.env(bee), "false", "a read made while the write is in flight is not evidence");
    r.keychainGate.wait = null;
    land.release();
    await tick();
    assert.equal(r.keychain.get(home), r.credential("keychain-b"));
    assert.equal(r.env(bee), "false", "the Keychain holds B but the write's readback is pending");
    r.keychainGate.readback = null;
    readback.release();
    await write;
    await refresh;
    assert.equal(await r.launch(bee), "false", "fresh evidence after the write names B, not the pinned A");
  } finally { r.close(); }
});

test("round 5 #2: a queued handoff's view reads the target account's Keychain", async () => {
  const r = await rig({ platform: "darwin" });
  try {
    const target = join(r.homes, "claude-other");
    r.provider.set("other-a", { accountUuid: "uuid-claude-other", organizationUuid: "org-1" });
    r.keychain.set(target, r.credential("other-a"));
    await r.verify("claude-other");
    const bee = await r.spawn("champion", { claudeConnectorsAttestation: champion });
    assert.equal(await r.launch(bee), undefined);
    await r.call("bee.handoff", { beeId: bee, idempotencyKey: "h-target", expected: { generation: 1 }, target: { agent: "claude", account: "claude-other" }, claudeConnectorsAttestation: champion }, kernel);
    assert.deepEqual(await r.view(bee), { allowed: true, reason: "allowed", pending: false });
    r.keychain.set(target, r.credential("other-b"));
    for (let read = 0; read < 2; read++) {
      assert.deepEqual(await r.view(bee), { allowed: false, reason: "off_unattested", pending: true }, "the target's Keychain-only switch shows");
    }
  } finally { r.close(); }
});

test("round 5 #3: a keyed re-attestation replays its receipt during a handoff", async () => {
  const r = await rig();
  try {
    const bee = await r.spawn("champion", { claudeConnectorsAttestation: champion });
    assert.equal(await r.launch(bee), undefined);
    const first = await r.call<{ outcome: string }>("bee.reconfigure", { beeId: bee, claudeConnectorsAttestation: { ...champion, homeEpoch: "home-2" }, idempotencyKey: "re-attest-1" }, kernel);
    await r.call("bee.handoff", { beeId: bee, idempotencyKey: "h-replay", expected: { generation: 1 }, target: { agent: "claude", account: "claude-me" } }, kernel);
    const replay = await r.call<{ outcome: string; deduped?: boolean }>("bee.reconfigure", { beeId: bee, claudeConnectorsAttestation: { ...champion, homeEpoch: "home-2" }, idempotencyKey: "re-attest-1" }, kernel);
    assert.equal(replay.deduped, true);
    assert.equal(replay.outcome, first.outcome);
    await assert.rejects(async () => r.call("bee.reconfigure", { beeId: bee, claudeConnectorsAttestation: champion, idempotencyKey: "re-attest-2" }, kernel), code("handoff_in_progress"), "a new keyed request still meets the guard");
  } finally { r.close(); }
});
