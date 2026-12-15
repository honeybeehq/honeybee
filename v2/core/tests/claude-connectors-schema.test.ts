import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCoreStore, SCHEMA_VERSION, type ClaudeConnectorsGrant } from "../src/index.ts";
import { MIN_READER_SCHEMA } from "../src/schema.ts";

const grant = (beeId: string): ClaudeConnectorsGrant => ({ beeId, purpose: "champion", personalHome: true, homeEpoch: "h1", executor: "claude", identities: {}, attestedAt: 1 });

function harness() {
  const dir = mkdtempSync(join(tmpdir(), "hb-cc-schema-"));
  const path = join(dir, "core.sqlite3");
  return { path, open: () => openCoreStore(path, { ephemeral: true }), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test("v65 → v66 is expand-only: defaults derive from the row, MIN_READER_SCHEMA stays 59", () => {
  assert.equal(SCHEMA_VERSION, 66);
  assert.equal(MIN_READER_SCHEMA, 59);
  const h = harness();
  try {
    const initial = h.open();
    initial.createAccount({ id: "claude-me", harness: "claude", homePath: "/tmp/homes/claude-me", label: "me" });
    initial.createAccount({ id: "claude-lease", harness: "claude", homePath: "/tmp/homes/claude-lease", label: "lease" });
    initial.setAccountLease("claude-lease", { shareId: "share", authorityNodeId: "authority", epoch: 2, expiresAt: 4_102_444_800_000, revokedAt: null, adoptedAt: null });
    initial.createAccount({ id: "codex-me", harness: "codex", homePath: "/tmp/homes/codex-me", label: "me" });
    const { bee } = initial.createBee({ name: "champion", agent: "claude", substrate: "hsr", cwd: "/tmp", account: "claude-me" });
    initial.close();

    const v65 = new DatabaseSync(h.path);
    v65.exec("DROP TABLE bee_claude_connector_grants; ALTER TABLE accounts DROP COLUMN claude_ai_connectors; ALTER TABLE runtimes DROP COLUMN claude_ai_connectors");
    v65.prepare("UPDATE meta SET value = '65' WHERE key = 'schema_version'").run();
    v65.close();

    const store = h.open();
    assert.deepEqual(store.schemaInfo(), { schemaVersion: 66, minReaderSchema: 59 });
    assert.equal(store.getAccount("claude-me")!.claudeAiConnectors, "champions");
    assert.equal(store.getAccount("claude-lease")!.claudeAiConnectors, "off");
    assert.equal(store.getAccount("codex-me")!.claudeAiConnectors, "off");
    assert.equal(store.claudeConnectorsGrant(bee.id), null);
    assert.equal(store.currentRuntime(bee.id)!.claudeAiConnectors, undefined);
    assert.throws(() => store.setAccountClaudeAiConnectors("claude-lease", "personal"), /not a local Claude account/);
    assert.throws(() => store.setAccountClaudeAiConnectors("codex-me", "personal"), /not a local Claude account/);
    assert.equal(store.setAccountClaudeAiConnectors("claude-me", "personal").account.claudeAiConnectors, "personal");
    store.setClaudeConnectorsGrant(bee.id, grant(bee.id));
    store.recordRuntimeClaudeAiConnectors(bee.id, 1, "allowed");
    assert.equal(store.currentRuntime(bee.id)!.claudeAiConnectors, "allowed");
    store.close();

    const older = new DatabaseSync(h.path);
    older.prepare("INSERT INTO accounts(id, harness, home_path, label, status, added_at, updated_at) VALUES('claude-older', 'claude', '/tmp/homes/claude-older', 'older', 'ok', 1, 1)").run();
    older.close();
    const reopened = h.open();
    assert.equal(reopened.getAccount("claude-older")!.claudeAiConnectors, "champions", "a row written by an older runtime takes the default");
    assert.equal(reopened.getAccount("claude-me")!.claudeAiConnectors, "personal");
    assert.equal(reopened.claudeConnectorsGrant(bee.id)?.purpose, "champion");
    reopened.close();
  } finally { h.cleanup(); }
});

test("grants live outside the bee row: never copied, bound to their bee, removed with it", () => {
  const h = harness();
  try {
    let store = h.open();
    const { bee: source } = store.createBee({ name: "source", agent: "claude", substrate: "hsr", cwd: "/tmp" });
    assert.equal(store.setClaudeConnectorsGrant(source.id, grant(source.id)).applied, true);
    assert.equal(store.setClaudeConnectorsGrant(source.id, { ...grant(source.id), attestedAt: 2 }).applied, false, "re-attesting the same facts is quiet");
    assert.throws(() => store.setClaudeConnectorsGrant(source.id, grant("someone-else")), /invalid grant/);
    const { bee: fork } = store.createBee({ name: "fork", agent: "claude", substrate: "hsr", cwd: "/tmp", forkedFrom: source.id, parentId: source.id, env: { ...source.env } });
    assert.equal(store.claudeConnectorsGrant(fork.id), null);
    assert.equal(store.pinClaudeConnectorsIdentity(source.id, "claude-me", "claude1:aaa"), true);
    assert.equal(store.pinClaudeConnectorsIdentity(source.id, "claude-me", "claude1:bbb"), false, "a pin never moves");
    assert.deepEqual(store.claudeConnectorsGrant(source.id)!.identities, { "claude-me": "claude1:aaa" });
    store.close();
    const raw = new DatabaseSync(h.path);
    raw.prepare("UPDATE bee_claude_connector_grants SET grant_json = ? WHERE bee_id = ?").run(JSON.stringify({ ...grant(fork.id) }), source.id);
    raw.close();
    store = h.open();
    assert.equal(store.claudeConnectorsGrant(source.id), null, "a row naming another bee is not a grant");
    assert.equal(store.setClaudeConnectorsGrant(source.id, null).applied, true);
    assert.equal(store.setClaudeConnectorsGrant(source.id, null).applied, false);
    store.setClaudeConnectorsGrant(source.id, grant(source.id));
    store.deleteBee(source.id);
    store.close();
    const after = new DatabaseSync(h.path);
    assert.equal((after.prepare("SELECT COUNT(*) AS n FROM bee_claude_connector_grants").get() as { n: number }).n, 0);
    after.close();
  } finally { h.cleanup(); }
});
