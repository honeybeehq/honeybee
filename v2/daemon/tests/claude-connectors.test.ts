import assert from "node:assert/strict";
import { test } from "node:test";
import type { ClaudeAiConnectorsScope, ClaudeConnectorsGrant, ClaudeConnectorsPurpose } from "../../core/src/types.ts";
import {
  CLAUDEAI_CONNECTORS_ENV,
  applyClaudeAiConnectorsDecision,
  parseClaudeConnectorsAttestation,
  resolveClaudeAiConnectors,
  type ClaudeAiConnectorsFacts,
} from "../src/claudeConnectors.ts";
import { RpcError } from "../src/protocol.ts";

const BEE = "bee-1";
const local = (scope: ClaudeAiConnectorsScope = "champions") => ({ id: "claude-me", harness: "claude", source: "local" as const, claudeAiConnectors: scope });
const grant = (purpose: ClaudeConnectorsPurpose, extra: Partial<ClaudeConnectorsGrant> = {}): ClaudeConnectorsGrant => ({
  beeId: BEE, purpose, personalHome: true, homeEpoch: null, executor: "claude", identities: {}, attestedAt: 1, ...extra,
});
const facts = (over: Partial<ClaudeAiConnectorsFacts> = {}): ClaudeAiConnectorsFacts => ({
  harness: "claude", beeId: BEE, account: local(), grant: grant("champion"), loginFingerprint: "claude1:aaa", explicitLayers: [], ...over,
});
const reason = (over: Partial<ClaudeAiConnectorsFacts> = {}) => resolveClaudeAiConnectors(facts(over)).reason;

test("trust matrix: only attested personal Champions (and personal chats under 'personal') on a local Claude login are allowed", () => {
  assert.deepEqual(resolveClaudeAiConnectors(facts()), { allowed: true, reason: "allowed" });
  assert.equal(reason({ account: local("personal") }), "allowed");
  assert.equal(reason({ grant: grant("personal_chat") }), "off_worker", "a personal chat is denied under 'champions'");
  assert.equal(reason({ grant: grant("personal_chat"), account: local("personal") }), "allowed");
  assert.equal(reason({ grant: grant("worker"), account: local("personal") }), "off_worker");
  assert.equal(reason({ grant: null }), "off_unattested", "a raw spawn has no grant");
  assert.equal(reason({ grant: grant("champion", { beeId: "parent" }) }), "off_unattested", "a grant copied from another bee is not this bee's");
  assert.equal(reason({ grant: grant("champion", { executor: "codex" }) }), "off_unattested", "a grant attested for another harness");
  assert.equal(reason({ grant: grant("champion", { personalHome: false }) }), "off_shared_home");
  assert.equal(reason({ account: local("off") }), "off_account");
  assert.equal(reason({ account: null }), "off_account");
  assert.equal(reason({ account: { ...local(), harness: "codex" } }), "off_account");
  assert.equal(reason({ account: { ...local("personal"), source: "leased" } }), "off_leased", "a leased login is hard-locked off even with a Champion grant");
  assert.equal(reason({ harness: "codex" }), "not_claude");
  assert.equal(reason({ loginFingerprint: null }), "off_unattested", "an unknown login identity is denied even without a pin");
});

test("a pinned login must match: a new login under the same account id loses the grant", () => {
  const pinned = grant("champion", { identities: { "claude-me": "claude1:aaa" } });
  assert.equal(reason({ grant: pinned, loginFingerprint: "claude1:aaa" }), "allowed");
  assert.equal(reason({ grant: pinned, loginFingerprint: "claude1:bbb" }), "off_unattested");
  assert.equal(reason({ grant: pinned, loginFingerprint: null }), "off_unattested");
  assert.equal(reason({ grant: pinned, account: { ...local(), id: "claude-other" }, loginFingerprint: "claude1:ccc" }), "allowed", "another local login is checked against its own scope");
});

test("explicit false/0 wins; denial writes false last over any explicit value", () => {
  for (const value of ["false", "0", " FALSE "]) {
    assert.equal(reason({ explicitLayers: [undefined, { [CLAUDEAI_CONNECTORS_ENV]: value }] }), "off_explicit");
  }
  assert.equal(reason({ explicitLayers: [{ [CLAUDEAI_CONNECTORS_ENV]: "true" }] }), "allowed");

  for (const [decision, before] of [
    [{ allowed: false, reason: "off_worker" }, "true"],
    [{ allowed: false, reason: "off_leased" }, "1"],
    [{ allowed: false, reason: "off_unattested" }, ""],
    [{ allowed: false, reason: "off_unattested" }, undefined],
  ] as const) {
    const env: Record<string, string> = before === undefined ? {} : { [CLAUDEAI_CONNECTORS_ENV]: before };
    applyClaudeAiConnectorsDecision(env, decision);
    assert.equal(env[CLAUDEAI_CONNECTORS_ENV], "false", `forged ${JSON.stringify(before)} is clamped`);
  }
  const stale = { [CLAUDEAI_CONNECTORS_ENV]: "false" };
  applyClaudeAiConnectorsDecision(stale, { allowed: true, reason: "allowed" });
  assert.equal(Object.hasOwn(stale, CLAUDEAI_CONNECTORS_ENV), false, "an inherited false is stripped when allowed");
  const kept = { [CLAUDEAI_CONNECTORS_ENV]: "true" };
  applyClaudeAiConnectorsDecision(kept, { allowed: true, reason: "allowed" });
  assert.equal(kept[CLAUDEAI_CONNECTORS_ENV], "true");
  const codex = { [CLAUDEAI_CONNECTORS_ENV]: "true" };
  applyClaudeAiConnectorsDecision(codex, { allowed: false, reason: "not_claude" });
  assert.equal(codex[CLAUDEAI_CONNECTORS_ENV], "true", "other harnesses are left alone");
});

test("attestation parsing is closed and versioned", () => {
  assert.equal(parseClaudeConnectorsAttestation(undefined, "spawn"), undefined);
  assert.equal(parseClaudeConnectorsAttestation(null, "bee.reconfigure"), null);
  assert.deepEqual(parseClaudeConnectorsAttestation({ version: 1, purpose: "champion", personalHome: true }, "spawn"), { purpose: "champion", personalHome: true, homeEpoch: null });
  assert.deepEqual(parseClaudeConnectorsAttestation({ version: 1, purpose: "personal_chat", personalHome: false, homeEpoch: "e7" }, "bee.handoff"), { purpose: "personal_chat", personalHome: false, homeEpoch: "e7" });
  for (const raw of [
    null,
    "champion",
    [],
    { purpose: "champion", personalHome: true },
    { version: 2, purpose: "champion", personalHome: true },
    { version: 1, purpose: "lead", personalHome: true },
    { version: 1, purpose: "champion", personalHome: "yes" },
    { version: 1, purpose: "champion", personalHome: true, homeEpoch: "" },
    { version: 1, purpose: "champion", personalHome: true, accountIdentity: "x" },
  ]) {
    assert.throws(() => parseClaudeConnectorsAttestation(raw, "spawn"), (error: unknown) => error instanceof RpcError && error.code === "invalid_request", JSON.stringify(raw));
  }
});
