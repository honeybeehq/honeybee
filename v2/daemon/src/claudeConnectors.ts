import {
  CLAUDE_CONNECTORS_PURPOSES,
  type AccountRow,
  type ClaudeAiConnectorsReason,
  type ClaudeConnectorsAttestation,
  type ClaudeConnectorsGrant,
} from "../../core/src/types.ts";
import { createHash } from "node:crypto";
import { RpcError } from "./protocol.ts";

export const CLAUDEAI_CONNECTORS_ENV = "ENABLE_CLAUDEAI_MCP_SERVERS";
export const CLAUDE_CONNECTORS_CAPABILITY = "claude.connectors.v1";
export const CLAUDE_CONNECTORS_ATTESTATION_PARAM = "claudeConnectorsAttestation";
export const CLAUDE_CONNECTORS_ATTESTATION_VERBS = ["spawn", "bee.handoff", "bee.reconfigure"] as const;
export const CLAUDE_CONNECTORS_SCOPE_VERB = "account.setClaudeAiConnectors";

const HOME_EPOCH_MAX = 256;

/** An opaque fingerprint of a Claude login identity; never the raw identity. */
export function claudeIdentityFingerprint(identity: { accountUuid: string; organizationUuid: string | null }): string {
  return `claude1:${createHash("sha256").update(`${identity.accountUuid}\0${identity.organizationUuid ?? ""}`).digest("hex").slice(0, 32)}`;
}

export interface ClaudeAiConnectorsDecision {
  allowed: boolean;
  reason: ClaudeAiConnectorsReason;
}

export interface ClaudeAiConnectorsFacts {
  harness: string;
  beeId: string;
  account: Pick<AccountRow, "id" | "harness" | "source" | "claudeAiConnectors"> | null;
  grant: ClaudeConnectorsGrant | null;
  loginFingerprint: string | null;
  explicitLayers: ReadonlyArray<Readonly<Record<string, string | undefined>> | undefined>;
}

export function explicitOptOut(value: string | undefined): boolean {
  if (value === undefined) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "false" || normalized === "0";
}

export function resolveClaudeAiConnectors(facts: ClaudeAiConnectorsFacts): ClaudeAiConnectorsDecision {
  const deny = (reason: Exclude<ClaudeAiConnectorsReason, "allowed">): ClaudeAiConnectorsDecision => ({ allowed: false, reason });
  if (facts.harness !== "claude") return deny("not_claude");
  const { account, grant } = facts;
  if (account?.source === "leased") return deny("off_leased");
  if (!account || account.harness !== "claude" || account.source !== "local" || account.claudeAiConnectors === "off") return deny("off_account");
  if (!grant || grant.beeId !== facts.beeId || grant.executor !== "claude") return deny("off_unattested");
  if (facts.loginFingerprint === null) return deny("off_unattested");
  const pinned = Object.hasOwn(grant.identities, account.id) ? grant.identities[account.id] : undefined;
  if (pinned !== undefined && pinned !== facts.loginFingerprint) return deny("off_unattested");
  if (!grant.personalHome) return deny("off_shared_home");
  const purposeAllowed = grant.purpose === "champion" || (grant.purpose === "personal_chat" && account.claudeAiConnectors === "personal");
  if (!purposeAllowed) return deny("off_worker");
  if (facts.explicitLayers.some((layer) => explicitOptOut(layer?.[CLAUDEAI_CONNECTORS_ENV]))) return deny("off_explicit");
  return { allowed: true, reason: "allowed" };
}

/** Denial writes the opt-out last, over any explicit value; an allowed launch keeps what the caller set. */
export function applyClaudeAiConnectorsDecision(env: Record<string, string>, decision: ClaudeAiConnectorsDecision): void {
  if (decision.reason === "not_claude") return;
  if (!decision.allowed) {
    env[CLAUDEAI_CONNECTORS_ENV] = "false";
    return;
  }
  if (explicitOptOut(env[CLAUDEAI_CONNECTORS_ENV])) delete env[CLAUDEAI_CONNECTORS_ENV];
}

/** `undefined` = not supplied; `null` = revoke; otherwise a validated attestation. */
export function parseClaudeConnectorsAttestation(raw: unknown, verb: string): ClaudeConnectorsAttestation | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) {
    if (verb === "spawn") throw new RpcError("invalid_request", `${verb}: ${CLAUDE_CONNECTORS_ATTESTATION_PARAM} cannot be null on spawn`);
    return null;
  }
  const where = `${verb}: ${CLAUDE_CONNECTORS_ATTESTATION_PARAM}`;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new RpcError("invalid_request", `${where} must be an object or null`);
  const value = raw as Record<string, unknown>;
  const unknownKey = Object.keys(value).find((key) => !["version", "purpose", "personalHome", "homeEpoch"].includes(key));
  if (unknownKey !== undefined) throw new RpcError("invalid_request", `${where} has unknown field ${JSON.stringify(unknownKey)}`);
  if (value.version !== 1) throw new RpcError("invalid_request", `${where}.version must be 1`);
  if (!(CLAUDE_CONNECTORS_PURPOSES as readonly unknown[]).includes(value.purpose)) throw new RpcError("invalid_request", `${where}.purpose must be one of ${CLAUDE_CONNECTORS_PURPOSES.join(", ")}`);
  if (typeof value.personalHome !== "boolean") throw new RpcError("invalid_request", `${where}.personalHome must be a boolean`);
  const homeEpoch = value.homeEpoch ?? null;
  if (homeEpoch !== null && (typeof homeEpoch !== "string" || homeEpoch.length === 0 || homeEpoch.length > HOME_EPOCH_MAX || homeEpoch.includes("\0"))) {
    throw new RpcError("invalid_request", `${where}.homeEpoch must be a non-empty string of at most ${HOME_EPOCH_MAX} characters, or null`);
  }
  return { purpose: value.purpose as ClaudeConnectorsAttestation["purpose"], personalHome: value.personalHome, homeEpoch };
}
