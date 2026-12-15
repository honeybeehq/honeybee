import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hashBeeHandoffRequest, openCoreStore, replayAudit, SCHEMA_VERSION, type AuditRow, type ClaudeConnectorsGrant, type CoreStore } from "../src/index.ts";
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
    v65.exec("DROP TABLE bee_claude_connector_grants; DROP TABLE bee_claude_connector_staged_grants; DROP TABLE account_login_identities; ALTER TABLE accounts DROP COLUMN claude_ai_connectors; ALTER TABLE runtimes DROP COLUMN claude_ai_connectors");
    v65.prepare("UPDATE meta SET value = '65' WHERE key = 'schema_version'").run();
    v65.close();

    const store = h.open();
    assert.deepEqual(store.schemaInfo(), { schemaVersion: 66, minReaderSchema: 59 });
    assert.equal(store.getAccount("claude-me")!.claudeAiConnectors, "champions");
    assert.equal(store.getAccount("claude-lease")!.claudeAiConnectors, "off");
    assert.equal(store.getAccount("codex-me")!.claudeAiConnectors, "off");
    assert.equal(store.claudeConnectorsGrant(bee.id), null);
    assert.equal(store.accountLoginIdentity("claude-me"), null);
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

test("replay matches dumpState across the upgrade and older-runtime writes that omit the connector fields", () => {
  const h = harness();
  try {
    const store = h.open();
    store.createAccount({ id: "claude-me", harness: "claude", homePath: "/tmp/homes/claude-me", label: "me" });
    store.createAccount({ id: "claude-lease", harness: "claude", homePath: "/tmp/homes/claude-lease", label: "lease" });
    store.setAccountLease("claude-lease", { shareId: "share", authorityNodeId: "authority", epoch: 2, expiresAt: 4_102_444_800_000, revokedAt: null, adoptedAt: null });
    store.setAccountClaudeAiConnectors("claude-me", "personal");
    store.setAccountPenalty("claude-me", 3);
    const { bee } = store.createBee({ name: "champion", agent: "claude", substrate: "hsr", cwd: "/tmp", account: "claude-me" });
    store.recordRuntimeClaudeAiConnectors(bee.id, 1, "allowed");
    store.updateRuntimeState(bee.id, 1, "running", { pid: 1, pidStartedAt: 1 });
    const scopeWrite = (row: AuditRow) => row.kind === "account.put" && (row.payload.changed as string[] | undefined)?.includes("claudeAiConnectors") === true;
    const decisionWrite = (row: AuditRow) => row.kind === "runtime.updated" && (row.payload.runtime as { state: string }).state === "booting";
    const olderRuntime = store.auditRows().map((row): AuditRow => {
      if (row.kind === "account.put" && !scopeWrite(row)) {
        const { claudeAiConnectors: _scope, ...account } = row.payload.account as Record<string, unknown>;
        return { ...row, payload: { ...row.payload, account } };
      }
      if ((row.kind === "runtime.updated" || row.kind === "runtime.created") && !decisionWrite(row)) {
        const { claudeAiConnectors: _decision, ...runtime } = row.payload.runtime as Record<string, unknown>;
        return { ...row, payload: { ...row.payload, runtime } };
      }
      return row;
    });
    const dump = store.dumpState();
    assert.equal(dump.accounts.find((a) => a.id === "claude-me")!.claudeAiConnectors, "personal");
    assert.equal(dump.accounts.find((a) => a.id === "claude-lease")!.claudeAiConnectors, "off");
    assert.equal(dump.runtimes.find((r) => r.beeId === bee.id)!.claudeAiConnectors, "allowed");
    assert.deepEqual(replayAudit(olderRuntime), dump);
    assert.deepEqual(replayAudit(store.auditRows()), dump);
    store.close();
  } finally { h.cleanup(); }
});

test("on open, staged grants a runtime without them left behind are reconciled before any launch", () => {
  const h = harness();
  try {
    let store: CoreStore = h.open();
    const queued = (name: string) => {
      const { bee } = store.createBee({ name, agent: "claude", substrate: "hsr", cwd: "/tmp", sessionLogPath: `/tmp/logs/${name}.jsonl` });
      store.updateRuntimeState(bee.id, 1, "running", { pid: 1, pidStartedAt: 1 });
      store.setClaudeConnectorsGrant(bee.id, grant(bee.id));
      const target = { agent: "claude", args: null, account: null };
      const request = { beeId: bee.id, expected: { generation: 1 }, target, instruction: null, stopAt: "idle" as const };
      const handoff = store.admitBeeHandoff({ ...request, idempotencyKey: `h-${name}`, requestHash: hashBeeHandoffRequest(request), target: { ...target, env: {} } });
      return { beeId: bee.id, handoffId: handoff.id };
    };
    const switched = queued("switched");
    store.stageClaudeConnectorsGrant(switched.handoffId, null);
    const failed = queued("failed");
    store.stageClaudeConnectorsGrant(failed.handoffId, null);
    const active = queued("active");
    store.stageClaudeConnectorsGrant(active.handoffId, grant(active.beeId));
    store.close();

    const v65 = new DatabaseSync(h.path);
    v65.prepare("UPDATE bee_handoffs SET phase = 'complete', target_generation = 2 WHERE id = ?").run(switched.handoffId);
    v65.prepare("UPDATE bee_handoffs SET phase = 'failed' WHERE id = ?").run(failed.handoffId);
    v65.prepare("UPDATE bees SET active_handoff_id = NULL WHERE id IN (?, ?)").run(switched.beeId, failed.beeId);
    v65.close();

    store = h.open();
    assert.equal(store.claudeConnectorsGrant(switched.beeId), null, "a switch made without the stage drops the stale grant until a fresh attestation");
    assert.equal(store.claudeConnectorsGrant(failed.beeId)?.purpose, "champion", "a pre-switch failure keeps the bee's own grant");
    assert.equal(store.claudeConnectorsGrant(active.beeId)?.purpose, "champion");
    assert.equal(store.hasStagedClaudeConnectorsGrant(active.beeId), true, "an active unswitched handoff keeps its stage");
    store.close();
    const after = new DatabaseSync(h.path);
    assert.deepEqual((after.prepare("SELECT handoff_id FROM bee_claude_connector_staged_grants").all() as Array<{ handoff_id: string }>).map((row) => row.handoff_id), [active.handoffId]);
    after.close();
  } finally { h.cleanup(); }
});
