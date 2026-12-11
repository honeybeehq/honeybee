import { LoginFlowService } from "../src/loginFlows.ts";
import { DatabaseSync } from "node:sqlite";
import { accountLine } from "../../cli/src/render.ts";
/**
 * Spec 08 at the daemon tier, in-process (AccountsService over a real store,
 * temp dirs, injected transports):
 *  - selection over the store: candidate rules (paused, credentialed,
 *    auth_needed skipped while a healthy one exists / last resort), the
 *    single-candidate short-circuit, the ported scoring over limits ROWS
 *    (incl. the operator's 30%/3h vs 25%/6d case), live-bee commitments,
 *    penalty, near-tie rotation through the cursor ROW, stale limits used and
 *    logged, the old log line format
 *  - limits: fetch → table (claude via home .credentials.json + injected
 *    usage transport; codex via injected app-server transport); freshness
 *    policy (older than 1h refreshed before an auto pick; fresh rows not;
 *    lone candidate never fetches); auth failure → auth_needed; recovery
 *  - activation: empty home activated from the vault + home defaults;
 *    populated home untouched byte for byte; no vault write ever from a
 *    spawn; claude keychain seed via injected writer
 *  - explicit recovery capture accepts the already-valid current credential
 *    without freshness drift (the login FLOW lives in login-flows.test.ts)
 *  - importer: the old registry layout → rows (dry-run + real, idempotent);
 *    env-only bee backfill by home path
 * SAFETY: temp dirs only. The one read of the REAL ~/.hive is a dry-run of
 * the importer (read-only; asserted by mtime) and is skipped when absent.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { openCoreStore, type AccountRow, type CoreStore } from "../../core/src/index.ts";
import type { ClaudeRefreshResult, RefreshedClaudeToken } from "../src/claudeRefreshTransport.ts";
const granted = (token: RefreshedClaudeToken): ClaudeRefreshResult => ({ kind: "success", token });
const refused: ClaudeRefreshResult = { kind: "rejected", httpStatus: 400, error: "invalid_grant", description: "Refresh token not found or invalid" };
import { CredentialAuthorityError } from "../src/claudeCredentialAuthority.ts";
import { AccountHolds, AccountsService, LeaseRefusal, ResetLimitsRefusal, accountRebindRefusal, defaultAgySignInCheck, defaultCodexRateLimits, defaultCodexResetLimits } from "../src/accountsService.ts";
import { RpcError } from "../src/protocol.ts";
import { activateHomeIfEmpty } from "../src/activation.ts";
import { loadNodeConfig, type NodeConfigFile, type ResolvedNodeConfig } from "../src/config.ts";
import { recipeFingerprint } from "../src/activation.ts";
import { parseCursorAuth } from "../src/cursorAuth.ts";
import { waitFor } from "./helpers.ts";
import { seedGatewayMcp } from "../src/gatewayMcpSeed.ts";
import { parseAgyOauthEmail } from "../src/agyCredentials.ts";
import { accountLabelEmail, claudeHomeEmail, codexAuthEmail } from "../src/accountEmail.ts";
import { claudeIdentityOf } from "../src/login/transports.ts";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

interface Rig {
  dir: string;
  store: CoreStore;
  cfg: ResolvedNodeConfig;
  log: string[];
  now: () => number;
  setNow: (t: number) => void;
  vault: string;
  homes: string;
  cleanup: () => void;
}

function rig(config: NodeConfigFile = {}, opts: { start?: number } = {}): Rig {
  const dir = mkdtempSync(join(tmpdir(), "hb-v2-accounts-"));
  const vault = join(dir, "vault");
  const homes = join(dir, "homes");
  const file: NodeConfigFile = {
    ...config,
    accounts: {
      vaultDir: vault,
      homesDir: homes,
      tmuxSocket: `hb-v2-acct-${process.pid}-${Math.random().toString(36).slice(2, 8)}`,
      limitsRefreshMs: 0,
      loginTimeoutMs: 15_000,
      ...(config.accounts?.allocationMode === "active"
        ? { allocationNodeId: "service-test", allocationOwner: { node: "service-test", epoch: "test-epoch" } }
        : {}),
      ...(config.accounts ?? {}),
    },
  };
  writeFileSync(join(dir, "config.json"), JSON.stringify(file));
  const cfg = loadNodeConfig(dir);
  let t = opts.start ?? Date.parse("2026-06-10T12:00:00Z");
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
    vault,
    homes,
    cleanup: () => {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function seedVault(r: Rig, harness: string, id: string, files: Record<string, string>): string {
  const dir = join(r.vault, harness, id);
  mkdirSync(dir, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(join(dir, rel, ".."), { recursive: true });
    writeFileSync(join(dir, rel), content);
  }
  return dir;
}

/** A real-shaped Claude OAuth document (far-future expiry, refresh chain present): admission judges the document, not the file's existence. */
const CLAUDE_VAULT_DOC = JSON.stringify({ claudeAiOauth: { accessToken: "vault-token", refreshToken: "vault-refresh", expiresAt: 4102444800000 } });

function addAccount(r: Rig, harness: string, label: string, opts: { penalty?: number; status?: "ok" | "paused" | "auth_needed"; addedAt?: number; vault?: Record<string, string> } = {}) {
  const id = `${harness}-${label}`;
  const account = r.store.createAccount({ id, harness, homePath: join(r.homes, id), label, penalty: opts.penalty ?? 0, status: opts.status ?? "ok", addedAt: opts.addedAt });
  seedVault(r, harness, id, opts.vault ?? (harness === "claude" ? { ".credentials.json": CLAUDE_VAULT_DOC } : { "auth.json": "{}" }));
  return account;
}

function limitsRow(r: Rig, id: string, weekly: number, fiveHour: number, weeklyResetsAt: number, opts: { fetchedAt?: number; fable?: number; readable?: boolean } = {}) {
  return r.store.putAccountLimits(id, {
    readable: opts.readable ?? true,
    fiveHour: { usedPercent: fiveHour, resetsAt: r.now() + 2 * HOUR, windowMinutes: 300 },
    weekly: { usedPercent: weekly, resetsAt: weeklyResetsAt, windowMinutes: 10_080 },
    ...(opts.fable !== undefined ? { fableWeekly: { usedPercent: opts.fable, resetsAt: weeklyResetsAt, windowMinutes: 10_080 } } : {}),
    fetchedAt: opts.fetchedAt ?? r.now(),
  });
}

function service(r: Rig, extra: Partial<ConstructorParameters<typeof AccountsService>[0]> = {}): AccountsService {
  return new AccountsService({
    store: r.store,
    cfg: r.cfg,
    log: (op) => r.log.push(op),
    now: r.now,
    platform: "linux",
    keychainReader: async () => null,
    keychainWriter: async () => false,
    keychainRemover: async () => false,
    gatewayMcpSeeder: async () => ({ status: "seeded", written: [] }),
    ...extra,
  });
}

// ---------------------------------------------------------------------------
// selection over the store
// ---------------------------------------------------------------------------

test("select.1: candidate rules — none registered / all paused / none credentialed are typed refusals; a lone candidate short-circuits without a limits read", () => {
  const r = rig();
  try {
    const svc = service(r);
    assert.equal(svc.pick("claude").ok, false);
    assert.equal((svc.pick("claude") as { code: string }).code, "no_accounts");
    const a = addAccount(r, "claude", "a", { status: "paused" });
    assert.equal((svc.pick("claude") as { code: string }).code, "all_paused");
    r.store.unpauseAccount(a.id, { by: "operator", owner: null }, "ok");
    // credentialed = vault OR home has the primary credential
    rmSync(join(r.vault, "claude", a.id), { recursive: true, force: true });
    assert.equal((svc.pick("claude") as { code: string }).code, "no_credentials");
    mkdirSync(a.homePath, { recursive: true });
    writeFileSync(join(a.homePath, ".credentials.json"), CLAUDE_VAULT_DOC);
    const lone = svc.pick("claude");
    assert.ok(lone.ok);
    assert.equal(lone.account.id, a.id);
    assert.equal(lone.candidates, 1);
    assert.match(lone.reason, /^only claude account with credentials$/);
    assert.equal(lone.limitsAgeMs, null, "no limits read for a lone candidate");
    assert.ok(r.log.some((l) => l === `account auto → ${a.id} — only claude account with credentials`), r.log.join("\n"));
    // an excluded lone candidate → no_untried
    assert.equal((svc.pick("claude", { excludeAccountIds: new Set([a.id]) }) as { code: string }).code, "no_untried");
  } finally {
    r.cleanup();
  }
});

test("select.2: the operator's case over ROWS — 30% weekly with 3h to reset beats 25% with 6 days; stale rows are used and logged as stale", () => {
  const r = rig();
  try {
    const svc = service(r);
    const far = addAccount(r, "claude", "far", { addedAt: 1 });
    const soon = addAccount(r, "claude", "soon", { addedAt: 2 });
    limitsRow(r, far.id, 25, 5, r.now() + 6 * DAY);
    limitsRow(r, soon.id, 30, 5, r.now() + 3 * HOUR, { fetchedAt: r.now() - 2 * HOUR }); // stale (>1h)
    const pick = svc.pick("claude");
    assert.ok(pick.ok);
    assert.equal(pick.account.id, soon.id);
    assert.match(pick.reason, /behind pace — surplus expires at reset/);
    assert.equal(pick.stale, true);
    assert.equal(pick.limitsAgeMs, 2 * HOUR);
    const line = r.log.find((l) => l.startsWith("account auto →"));
    assert.ok(line);
    assert.match(line, /^account auto → claude-soon \(weekly 30%, 5h 5%, limits 120 min old \(stale\)\) — least effective weekly load \(\d+% behind pace — surplus expires at reset\)$/);
  } finally {
    r.cleanup();
  }
});

test("allocation.1: active owner admissions are durable, proportional, and fail closed without complete fleet activity", () => {
  const r = rig({ accounts: {
    allocationMode: "active",
    allocationPlanCapacityUnits: { large: 3, small: 1 },
  } });
  try {
    const svc = service(r);
    const large = addAccount(r, "claude", "large");
    const small = addAccount(r, "claude", "small");
    for (const [account, plan] of [[large, "large"], [small, "small"]] as const) {
      r.store.putAccountLimits(account.id, {
        readable: true,
        plan,
        fetchedAt: r.now(),
        fiveHour: { usedPercent: 5, resetsAt: r.now() + 4 * HOUR, windowMinutes: 300 },
        weekly: { usedPercent: 5, resetsAt: r.now() + 6 * DAY, windowMinutes: 10_080 },
      });
    }
    const scope = svc.allocationScope("claude");
    const context = { version: 1 as const, authority: { node: "service-test", epoch: "test-epoch" }, scope, revision: "fleet-1", observedAt: r.now(), complete: true, accounts: [] };
    const counts = new Map<string, number>();
    for (let i = 0; i < 8; i += 1) {
      const result = svc.admitNewWork("claude", { operation: "spawn", requestKey: `node-race-${i}`, context });
      assert.equal(result.ok, true);
      if (!result.ok) continue;
      counts.set(result.account.id, (counts.get(result.account.id) ?? 0) + 1);
      assert.ok(result.reservation);
    }
    assert.deepEqual(Object.fromEntries(counts), { "claude-large": 6, "claude-small": 2 });
    assert.equal(r.store.listUnreconciledAccountAdmissions(r.now()).length, 8);

    const unknown = svc.admitNewWork("claude", { operation: "spawn", requestKey: "missing-remote", context: null });
    assert.equal(unknown.ok, false);
    if (!unknown.ok) assert.equal(unknown.receipt.reason, "activity_unknown");
    const staleOwner = svc.admitNewWork("claude", {
      operation: "spawn", requestKey: "wrong-owner-epoch",
      context: { ...context, authority: { node: "service-test", epoch: "old-epoch" } },
    });
    assert.equal(staleOwner.ok, false);
    if (!staleOwner.ok) assert.equal(staleOwner.receipt.reason, "activity_unknown");
  } finally {
    r.cleanup();
  }
});

test("allocation.2: all protected accounts return a typed wait; there is no singleton or least-bad fallback", () => {
  const r = rig({ accounts: { allocationMode: "active" } });
  try {
    const svc = service(r);
    const account = addAccount(r, "claude", "only");
    r.store.putAccountLimits(account.id, {
      readable: true,
      fetchedAt: r.now(),
      weekly: { usedPercent: 89, resetsAt: r.now() + 6 * DAY, windowMinutes: 10_080 },
    });
    const context = { version: 1 as const, authority: { node: "service-test", epoch: "test-epoch" }, scope: svc.allocationScope("claude"), revision: "fleet-2", observedAt: r.now(), complete: true, accounts: [] };
    const result = svc.admitNewWork("claude", { operation: "swap", requestKey: "cross-90", context });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.code, "account_wait");
      assert.equal(result.receipt.reason, "completion_reserve");
      assert.equal(result.receipt.account, null);
    }
  } finally {
    r.cleanup();
  }
});

test("allocation.3: authoritative local activity charges long sessions and lets idle history age out", () => {
  const r = rig({ accounts: { allocationMode: "active", allocationRecentGraceMs: 15 * 60_000 } });
  try {
    const long = addAccount(r, "claude", "long");
    const idle = addAccount(r, "claude", "idle");
    const { bee: longBee } = r.store.createBee({ name: "long", agent: "claude", substrate: "hsr", cwd: "/tmp", account: long.id });
    r.store.updateRuntimeState(longBee.id, 1, "running", { pid: 1, pidStartedAt: r.now() });
    const { bee: idleBee } = r.store.createBee({ name: "idle", agent: "claude", substrate: "hsr", cwd: "/tmp", account: idle.id });
    r.store.updateRuntimeState(idleBee.id, 1, "running", { pid: 2, pidStartedAt: r.now() });
    r.store.updateRuntimeState(idleBee.id, 1, "stopped", { exitCause: "clean" });
    r.setNow(r.now() + 12 * HOUR);
    limitsRow(r, long.id, 10, 10, r.now() + 6 * DAY);
    limitsRow(r, idle.id, 10, 10, r.now() + 6 * DAY);
    const svc = service(r);
    const context = { version: 1 as const, authority: { node: "service-test", epoch: "test-epoch" }, scope: svc.allocationScope("claude"), revision: "fleet-activity", observedAt: r.now(), complete: true, accounts: [] };
    const result = svc.admitNewWork("claude", { operation: "spawn", requestKey: "activity-pick", context });
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.account.id, idle.id);
  } finally {
    r.cleanup();
  }
});

test("allocation.4: only fresh provider evidence after exhaustion reopens headroom", () => {
  const r = rig({ accounts: { allocationMode: "active" } });
  try {
    const account = addAccount(r, "claude", "restored");
    limitsRow(r, account.id, 2, 2, r.now() + 6 * DAY);
    r.store.recordAccountExhaustion(account.id, r.now() + 1);
    r.setNow(r.now() + 2);
    const svc = service(r);
    const context = { version: 1 as const, authority: { node: "service-test", epoch: "test-epoch" }, scope: svc.allocationScope("claude"), revision: "fleet-reset", observedAt: r.now(), complete: true, accounts: [] };
    const oldEvidence = svc.admitNewWork("claude", { operation: "spawn", requestKey: "before-refresh", context });
    assert.equal(oldEvidence.ok, false, "a low snapshot from before exhaustion is not restoration evidence");

    limitsRow(r, account.id, 2, 2, r.now() + 6 * DAY);
    const freshEvidence = svc.admitNewWork("claude", { operation: "spawn", requestKey: "after-refresh", context });
    assert.equal(freshEvidence.ok, true, "fresh verified headroom after the exhaustion event reopens admission");
  } finally {
    r.cleanup();
  }
});

test("allocation.5: a remotely observed claim replaces its owner hold without a gap or double count", () => {
  const r = rig({ accounts: { allocationMode: "active" } });
  try {
    const account = addAccount(r, "claude", "shared");
    limitsRow(r, account.id, 87, 20, r.now() + DAY);
    const svc = service(r);
    const base = { version: 1 as const, authority: { node: "service-test", epoch: "test-epoch" }, scope: svc.allocationScope("claude"), observedAt: r.now(), complete: true };
    const first = svc.admitNewWork("claude", {
      operation: "spawn", requestKey: "owner-hold", context: { ...base, revision: "before-remote", accounts: [] },
    });
    assert.equal(first.ok, true);
    if (!first.ok || !first.reservation) return;

    const doubleCounted = svc.admitNewWork("claude", {
      operation: "spawn", requestKey: "double-counted",
      context: { ...base, revision: "remote-without-claim-id", accounts: [
        { account: account.id, active: 0, recent: 0, pending: 1, ongoingUnits: 1 },
      ] },
    });
    assert.equal(doubleCounted.ok, false, "the still-held owner claim plus remote pending work is conservative");

    const reconciled = svc.admitNewWork("claude", {
      operation: "spawn", requestKey: "observed-on-worker",
      context: { ...base, revision: "remote-observed-claim", accounts: [
        { account: account.id, active: 0, recent: 0, pending: 1, ongoingUnits: 1, observedClaimIds: [first.reservation.id] },
      ] },
    });
    assert.equal(reconciled.ok, true, "remote activity replaces the matching owner hold exactly once");
  } finally {
    r.cleanup();
  }
});

test("allocation.6: node activity reports authoritative pending work, freshness, and observed claims", () => {
  const r = rig({ accounts: { allocationMode: "active" } });
  try {
    const account = addAccount(r, "claude", "activity");
    const { bee } = r.store.createBee({ id: "activity-bee", name: "activity", agent: "claude", substrate: "hsr", cwd: r.dir, account: account.id });
    r.store.updateRuntimeState(bee.id, 1, "running", { pid: 1, pidStartedAt: r.now() });
    r.store.updateRuntimeState(bee.id, 1, "stopped", { exitCause: "clean" });
    const claim = r.store.reserveAccountAdmission({
      id: "activity-claim", requestKey: "activity-claim-key", scope: "claude:provider-accounts", account: account.id,
      operation: "spawn", units: 1, expiresAt: r.now() + 60_000, reconcileAfterGeneration: 1, receipt: { version: 1 },
    });
    r.store.bindAccountAdmission(claim.id, bee.id);
    r.store.send(bee.id, "queued work", { sender: "operator" });
    const activity = service(r).nodeActivity("claude");
    assert.equal(activity.node, "service-test");
    assert.deepEqual(activity.authority, { node: "service-test", epoch: "test-epoch" });
    assert.equal(activity.scope, "claude:provider-accounts");
    assert.equal(activity.observedAt, r.now());
    assert.equal(activity.freshUntil, r.now() + r.cfg.accounts.allocationActivityFreshMs);
    assert.match(activity.revision, /^service-test:\d+$/);
    assert.deepEqual(activity.accounts, [{
      account: account.id, active: 0, recent: 0, pending: 1, ongoingUnits: 1,
      observedClaimIds: [claim.id],
    }]);
  } finally {
    r.cleanup();
  }
});

test("select.3: auth_needed accounts are skipped while a healthy one exists (named in the reason) and refused (typed) otherwise; paused never", () => {
  const r = rig();
  try {
    const svc = service(r);
    const bad = addAccount(r, "codex", "bad", { status: "auth_needed", addedAt: 1 });
    const good = addAccount(r, "codex", "good", { addedAt: 2 });
    limitsRow(r, bad.id, 0, 0, r.now() + DAY);
    limitsRow(r, good.id, 90, 0, r.now() + DAY);
    const pick = svc.pick("codex");
    assert.ok(pick.ok);
    assert.equal(pick.account.id, good.id, "an auth-failed account must not win even with the lowest load");
    assert.match(pick.reason, new RegExp(`only healthy codex account with credentials; skipped ${bad.id} for recent auth failure`));
    // recovery evidence returns the account to auto selection
    r.store.setAccountStatus(bad.id, "ok");
    const recovered = svc.pick("codex");
    assert.ok(recovered.ok);
    assert.equal(recovered.account.id, bad.id);
    // every candidate auth_needed → no last resort: a typed refusal naming the accounts
    r.store.setAccountStatus(bad.id, "auth_needed");
    r.store.setAccountStatus(good.id, "auth_needed");
    const refused = svc.pick("codex");
    assert.ok(!refused.ok);
    assert.equal(refused.code, "auth_needed");
    assert.match(refused.message, new RegExp(`${bad.id}: recent auth failure`));
    assert.match(refused.message, new RegExp(`${good.id}: recent auth failure`));
    // paused is out of the pool entirely; the remaining auth_needed account still never wins
    r.store.setAccountStatus(good.id, "paused");
    const p = svc.pick("codex");
    assert.ok(!p.ok);
    assert.equal(p.code, "auth_needed");
    r.store.setAccountStatus(bad.id, "ok");
    const only = svc.pick("codex");
    assert.ok(only.ok);
    assert.equal(only.account.id, bad.id);
  } finally {
    r.cleanup();
  }
});

test("select.4: live-bee commitments steer around a busy account; the winner's in-flight load and penalty are named", () => {
  const r = rig();
  try {
    const svc = service(r);
    const busy = addAccount(r, "claude", "busy", { addedAt: 1 });
    const quiet = addAccount(r, "claude", "quiet", { addedAt: 2 });
    // busy is emptier on provider numbers (10 vs 20) but hosts two workers.
    limitsRow(r, busy.id, 10, 10, r.now() + 6 * HOUR);
    limitsRow(r, quiet.id, 20, 10, r.now() + 6 * HOUR);
    for (const name of ["w1", "w2"]) {
      const { bee } = r.store.createBee({ name, agent: "claude", substrate: "hsr", cwd: "/tmp", account: busy.id });
      r.store.updateRuntimeState(bee.id, 1, "running", { pid: 1, pidStartedAt: 1 });
    }
    // an idle bee on quiet is a parked commitment (+2), a stopped one nothing
    const { bee: idle } = r.store.createBee({ name: "idle", agent: "claude", substrate: "hsr", cwd: "/tmp", account: quiet.id });
    r.store.updateRuntimeState(idle.id, 1, "running", { pid: 2, pidStartedAt: 1 });
    r.store.updateRuntimeState(idle.id, 1, "idle");
    const pick = svc.pick("claude");
    assert.ok(pick.ok);
    assert.equal(pick.account.id, quiet.id);
    assert.match(pick.reason, /\+2 in-flight/);
    // penalty: the operator's hint moves the pick
    r.store.setAccountPenalty(quiet.id, 40);
    const penalized = svc.pick("claude");
    assert.ok(penalized.ok);
    assert.equal(penalized.account.id, busy.id);
    assert.match(penalized.reason, /\+16 in-flight/);
  } finally {
    r.cleanup();
  }
});

test("select.5: near-ties rotate through the per-harness cursor ROW (a same-instant burst spreads); a Fable model reaches the scoring", () => {
  const r = rig();
  try {
    const svc = service(r);
    const ids = ["a", "b", "c"].map((l, i) => addAccount(r, "claude", l, { addedAt: i + 1 }).id);
    for (const id of ids) limitsRow(r, id, 10, 10, r.now() + 6 * HOUR);
    const picks: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const p = svc.pick("claude");
      assert.ok(p.ok);
      picks.push(p.account.id);
    }
    // 2026-09-02: each pick debits its account (+10 for 15 min), so the third
    // same-instant pick lands on the untouched account by SCORE, not by cursor;
    // only the fourth — all three debited alike — is a near-tie rotation.
    assert.deepEqual(picks, ["claude-a", "claude-b", "claude-c", "claude-c"]);
    assert.equal(r.store.getSelectionCursor("claude")?.lastAccountId, "claude-c");
    assert.match(r.log.filter((l) => l.startsWith("account auto"))[3] as string, /near-tie rotation among 3 accounts/);
    assert.match(r.log.filter((l) => l.startsWith("account auto"))[3] as string, /\+10 in-flight/);
    // Fable: a's Fable allowance is almost empty — a Fable spawn avoids it, a plain one does not
    limitsRow(r, "claude-a", 10, 10, r.now() + 6 * HOUR, { fable: 99 });
    limitsRow(r, "claude-b", 40, 10, r.now() + 6 * HOUR, { fable: 60 });
    r.store.removeAccount("claude-c");
    const plain = svc.pick("claude");
    assert.ok(plain.ok);
    assert.equal(plain.account.id, "claude-a");
    const fable = svc.pick("claude", { model: "claude-fable-5" });
    assert.ok(fable.ok);
    assert.equal(fable.account.id, "claude-b");
    assert.match(fable.reason, /Fable/);
  } finally {
    r.cleanup();
  }
});

test("select.6: rr cycles in registration order, skips auth failures, and does not disturb auto's near-tie cursor", () => {
  const r = rig();
  try {
    const svc = service(r);
    const a = addAccount(r, "claude", "a", { addedAt: 1 });
    const bad = addAccount(r, "claude", "bad", { addedAt: 2, status: "auth_needed" });
    const c = addAccount(r, "claude", "c", { addedAt: 3 });
    r.store.setSelectionCursor("claude", a.id);

    const picks = [svc.pickRoundRobin("claude"), svc.pickRoundRobin("claude"), svc.pickRoundRobin("claude")];
    assert.ok(picks.every((pick) => pick.ok));
    assert.deepEqual(picks.map((pick) => pick.ok ? pick.account.id : null), [a.id, c.id, a.id]);
    assert.match(picks[0]!.reason, /skipped claude-bad for recent auth failure or an unusable credential/);
    assert.equal(r.store.getSelectionCursor("rr:claude")?.lastAccountId, a.id);
    assert.equal(r.store.getSelectionCursor("claude")?.lastAccountId, a.id, "rr has a separate cursor from auto near-ties");
    assert.ok(r.log.some((line) => line.startsWith("account rr → claude-a")));

    r.store.setAccountStatus(bad.id, "ok");
    const restored = [svc.pickRoundRobin("claude"), svc.pickRoundRobin("claude"), svc.pickRoundRobin("claude")];
    assert.deepEqual(restored.map((pick) => pick.ok ? pick.account.id : null), [bad.id, c.id, a.id]);
  } finally {
    r.cleanup();
  }
});

test("select.7: pick debits expire; measured velocity from consecutive refreshes ages and projects the hot account out; exhaustion evidence is a down-tier class until the cool-off", async () => {
  const r = rig();
  try {
    const fiveHourPct = new Map<string, number>();
    // Fixed boundaries: the provider reports the same window across reads.
    const fiveHourResetsAt = new Date(r.now() + 3 * HOUR).toISOString();
    const weeklyResetsAt = new Date(r.now() + 3 * DAY).toISOString();
    const svc = service(r, {
      fetchers: {
        claudeUsage: async (token) => ({
          five_hour: { utilization: fiveHourPct.get(token) ?? 0, resets_at: fiveHourResetsAt },
          seven_day: { utilization: 10, resets_at: weeklyResetsAt },
        }),
      },
      keychainReader: async () => null,
    });
    const creds = (token: string) => ({ ".credentials.json": JSON.stringify({ claudeAiOauth: { accessToken: token, expiresAt: r.now() + DAY, subscriptionType: "max" } }) });
    const hot = addAccount(r, "claude", "hot", { addedAt: 1, vault: creds("hot-token") });
    const cool = addAccount(r, "claude", "cool", { addedAt: 2, vault: creds("cool-token") });
    // Debit: two equal accounts, two picks in the same instant → both used once;
    // after the ttl the debit is gone and the cursor rotation resumes.
    fiveHourPct.set("hot-token", 5);
    fiveHourPct.set("cool-token", 5);
    await svc.refreshLimits();
    const first = svc.pick("claude");
    const second = svc.pick("claude");
    assert.ok(first.ok && second.ok);
    assert.notEqual(first.account.id, second.account.id, "the second pick sees the first's +10 debit");
    assert.doesNotMatch(second.reason, /near-tie rotation/, "steered by score, not by the cursor");
    // Both debited alike → the third pick is a near-tie again, and its reason names the debit.
    const third = svc.pick("claude");
    assert.ok(third.ok);
    assert.match(third.reason, /\+10 in-flight/);
    r.setNow(r.now() + 16 * 60_000);
    const later = svc.pick("claude");
    assert.ok(later.ok);
    assert.doesNotMatch(later.reason, /in-flight/, "debits decayed");
    // Velocity: hot goes 30 → 45 in 15 minutes (60/h); cool stays put.
    const t0 = r.now();
    fiveHourPct.set("hot-token", 30);
    await svc.refreshLimits();
    r.setNow(t0 + 15 * 60_000);
    fiveHourPct.set("hot-token", 45);
    await svc.refreshLimits();
    assert.equal(svc.velocitiesOf(hot.id)?.fiveHour, 60);
    assert.equal(svc.velocitiesOf(cool.id)?.fiveHour, 0);
    // The picker sees it: 45 + (60 + 20) × 1h = 125 → projected over the 5h line; cool wins outright.
    r.setNow(r.now() + 16 * 60_000); // debits gone
    const steered = svc.pick("claude");
    assert.ok(steered.ok);
    assert.equal(steered.account.id, cool.id);
    const line = r.log.filter((l) => l.startsWith("account auto →")).at(-1) as string;
    assert.match(line, /5h 5%/);
    assert.ok(!line.includes("+60/h"), "the winner's own cell is printed; hot's velocity is not");
    // Velocity is re-measured every refresh: hot cools to 4/h (45 → 46 in 15 min)
    // while cool jumps to 70%. Now cool is the one projected over (70 + 20 = 90)
    // and hot (46 + 24 = 70) is clear again.
    fiveHourPct.set("cool-token", 70);
    fiveHourPct.set("hot-token", 46);
    r.setNow(r.now() + 15 * 60_000);
    await svc.refreshLimits();
    // one point over the 31 minutes since the last read (16 + 15) ≈ 1.9/h
    const cooled = svc.velocitiesOf(hot.id)?.fiveHour ?? NaN;
    assert.ok(cooled > 1.9 && cooled < 2, `velocity ${cooled}`);
    r.setNow(r.now() + 16 * 60_000); // debits gone
    const flipped = svc.pick("claude");
    assert.ok(flipped.ok);
    assert.equal(flipped.account.id, hot.id);
    assert.match(r.log.filter((l) => l.startsWith("account auto →")).at(-1) as string, /5h 46% \+2\/h/);
  } finally {
    r.cleanup();
  }
});

test("select.8: exhaustion evidence down-tiers an account for the cool-off, then it competes again", () => {
  const r = rig();
  try {
    const svc = service(r);
    const a = addAccount(r, "claude", "a", { addedAt: 1 });
    const b = addAccount(r, "claude", "b", { addedAt: 2 });
    limitsRow(r, a.id, 10, 10, r.now() + 3 * DAY);
    limitsRow(r, b.id, 60, 10, r.now() + 3 * DAY);
    r.store.recordAccountExhaustion(a.id, r.now());
    const pick = svc.pick("claude");
    assert.ok(pick.ok);
    assert.equal(pick.account.id, b.id, "a is emptier but the provider just refused it");
    // Rotation's explicit exclusion still works on top.
    assert.equal((svc.pick("claude", { excludeAccountIds: new Set([b.id]), excludeRecentlyExhausted: true }) as { code: string }).code, "no_untried");
    // After the cool-off the evidence is stale and a competes on load again.
    r.setNow(r.now() + r.cfg.accounts.exhaustionCoolOffMs + 1);
    limitsRow(r, a.id, 10, 10, r.now() + 3 * DAY);
    limitsRow(r, b.id, 60, 10, r.now() + 3 * DAY);
    const again = svc.pick("claude");
    assert.ok(again.ok);
    assert.equal(again.account.id, a.id);
  } finally {
    r.cleanup();
  }
});

test("select.9: an account at or past its weekly ceiling leaves auto, rr and admission until its window resets", () => {
  const r = rig({ accounts: { allocationMode: "active" } });
  try {
    const svc = service(r);
    const personal = addAccount(r, "claude", "personal", { addedAt: 1 });
    const fleet = addAccount(r, "claude", "fleet", { addedAt: 2 });
    limitsRow(r, personal.id, 40, 0, r.now() + 2 * DAY, { fable: 70 });
    limitsRow(r, fleet.id, 70, 0, r.now() + 2 * DAY, { fable: 20 });
    const uncapped = svc.pick("claude");
    assert.ok(uncapped.ok);
    assert.equal(uncapped.account.id, personal.id);

    r.store.setAccountWeeklyCeiling(personal.id, 40);
    assert.deepEqual(svc.weeklyCeilingBreach(r.store.getAccount(personal.id)!), { window: "weekly", usedPercent: 40, ceiling: 40 });
    const auto = svc.pick("claude");
    assert.ok(auto.ok);
    assert.equal(auto.account.id, fleet.id);
    for (let i = 0; i < 2; i += 1) {
      const rr = svc.pickRoundRobin("claude");
      assert.ok(rr.ok);
      assert.equal(rr.account.id, fleet.id);
    }
    const scope = svc.allocationScope("claude");
    const context = { version: 1 as const, authority: { node: "service-test", epoch: "test-epoch" }, scope, revision: "fleet-1", observedAt: r.now(), complete: true, accounts: [] };
    const admitted = svc.admitNewWork("claude", { operation: "spawn", requestKey: "ceiling-admission", context });
    assert.ok(admitted.ok);
    assert.equal(admitted.account.id, fleet.id);
    assert.deepEqual(
      admitted.receipt.candidates.find((candidate) => candidate.accountId === personal.id),
      { accountId: personal.id, status: "ineligible", reason: "ceiling" },
    );

    r.store.setAccountWeeklyCeiling(personal.id, 60);
    assert.equal(svc.weeklyCeilingBreach(r.store.getAccount(personal.id)!), null);
    assert.equal(svc.weeklyCeilingBreach(r.store.getAccount(personal.id)!, "claude-fable-5-1")?.window, "fableWeekly");
    const fable = svc.pick("claude", { model: "claude-fable-5-1" });
    assert.ok(fable.ok);
    assert.equal(fable.account.id, fleet.id);

    r.store.setAccountWeeklyCeiling(personal.id, 30);
    r.store.setAccountWeeklyCeiling(fleet.id, 50);
    const none = svc.pick("claude");
    assert.equal(none.ok, false);
    if (!none.ok) {
      assert.equal(none.code, "all_paused");
      assert.match(none.message, /past its weekly ceiling/);
    }

    r.setNow(r.now() + 3 * DAY);
    assert.equal(svc.weeklyCeilingBreach(r.store.getAccount(personal.id)!), null, "a reset window no longer binds");
    assert.ok(svc.pick("claude").ok);
  } finally {
    r.cleanup();
  }
});

// ---------------------------------------------------------------------------
// limits fetch → table; freshness policy
// ---------------------------------------------------------------------------

test("limits.0:the real Codex app-server transport returns typed success and authentication failures", async () => {
  const r = rig();
  try {
    // This smoke includes a real process spawn. Keep its test budget above
    // the production-path timing assertions exercised with injected clocks;
    // loaded developer/CI hosts routinely need more than the 750 ms RPC
    // slice produced by a 1 s aggregate timeout.
    const smokeTimeoutMs = 5_000;
    const stub = join(r.dir, "codex-stub");
    const writeStub = (messages: unknown[]) => {
      writeFileSync(stub, [
        "#!/usr/bin/env node",
        `for (const message of ${JSON.stringify(messages)}) process.stdout.write(JSON.stringify(message) + "\\n");`,
        "setInterval(() => undefined, 1000);",
      ].join("\n"));
      chmodSync(stub, 0o700);
    };
    const home = join(r.homes, "codex-transport");
    writeStub([
      { id: 1, result: {} },
      { id: 2, result: { rateLimits: { primary: { usedPercent: 9, windowDurationMins: 300 } } } },
    ]);
    assert.deepEqual(await defaultCodexRateLimits(smokeTimeoutMs, stub)(home), {
      ok: true,
      limits: { primary: { usedPercent: 9, windowDurationMins: 300 }, rateLimitResetCredits: null },
    });

    writeStub([{ id: 1, error: { code: 401, message: "Unauthorized credential" } }]);
    const failed = await defaultCodexRateLimits(smokeTimeoutMs, stub)(home);
    assert.equal(failed.ok, false);
    if (!failed.ok) {
      assert.equal(failed.unreadableReason, "auth_failed");
      assert.match(failed.error, /Unauthorized/);
    }
  } finally {
    r.cleanup();
  }
});

test("reset limits: passes one key through consume, accepts only closed outcomes, refreshes, and preserves count-only credits", async () => {
  const r = rig();
  try {
    const calls: Array<{ home: string; key: string; creditId?: string }> = [];
    let outcome: "reset" | "alreadyRedeemed" | "nothingToReset" | "noCredit" = "reset";
    const svc = service(r, { fetchers: { codexResetLimits: async (home, key, creditId) => {
      calls.push({ home, key, ...(creditId ? { creditId } : {}) });
      return {
        ok: true,
        outcome,
        limits: {
          primary: { usedPercent: 0, windowDurationMins: 300 },
          rateLimitResetCredits: { availableCount: 3, credits: null },
        },
      };
    } } });
    const account = addAccount(r, "codex", "reset");
    for (const expected of ["reset", "alreadyRedeemed", "nothingToReset", "noCredit"] as const) {
      outcome = expected;
      const result = await svc.resetLimits(account, "same-logical-key", "credit-1");
      assert.equal(result.outcome, expected);
      assert.deepEqual(result.limits.rateLimitResetCredits, { availableCount: 3, credits: null });
    }
    assert.deepEqual(calls.map((call) => call.key), Array(4).fill("same-logical-key"));
    assert.ok(calls.every((call) => call.creditId === "credit-1"));

    const wrong = addAccount(r, "claude", "wrong");
    await assert.rejects(() => svc.resetLimits(wrong, "k"), (error: unknown) =>
      error instanceof ResetLimitsRefusal && error.code === "harness_mismatch");
    const uncertain = service(r, { fetchers: { codexResetLimits: async () => ({ ok: false, code: "provider_outcome_uncertain", error: "transport closed after write" }) } });
    await assert.rejects(() => uncertain.resetLimits(account, "retry-me"), (error: unknown) =>
      error instanceof ResetLimitsRefusal && error.code === "provider_outcome_uncertain");
  } finally {
    r.cleanup();
  }
});

test("reset transport: sends the supplied key, refreshes after redemption, and rejects unknown outcomes", async () => {
  const r = rig();
  try {
    const stub = join(r.dir, "codex-reset-stub.cjs");
    const writeStub = (outcome: string) => {
      writeFileSync(stub, [
        "#!/usr/bin/env node",
        "const readline = require('node:readline');",
        "const rl = readline.createInterface({ input: process.stdin });",
        `const outcome = ${JSON.stringify(outcome)};`,
        "rl.on('line', line => { const m = JSON.parse(line); if (m.id === 1) console.log(JSON.stringify({id:1,result:{}})); else if (m.id === 2) console.log(JSON.stringify({id:2,result:{outcome}})); else if (m.id === 3) console.log(JSON.stringify({id:3,result:{rateLimits:{primary:{usedPercent:0,windowDurationMins:300}},rateLimitResetCredits:{availableCount:0,credits:[]}}})); });",
      ].join("\n"));
      chmodSync(stub, 0o700);
    };
    writeStub("alreadyRedeemed");
    assert.deepEqual(await defaultCodexResetLimits(5_000, stub)(join(r.homes, "reset"), "fixed-key", "credit-x"), {
      ok: true,
      outcome: "alreadyRedeemed",
      limits: {
        primary: { usedPercent: 0, windowDurationMins: 300 },
        rateLimitResetCredits: { availableCount: 0, credits: [] },
      },
    });
    writeStub("futureOutcome");
    const unknown = await defaultCodexResetLimits(5_000, stub)(join(r.homes, "reset"), "fixed-key");
    assert.equal(unknown.ok, false);
    if (!unknown.ok) assert.match(unknown.error, /unknown reset outcome/);

    writeFileSync(stub, [
      "#!/usr/bin/env node",
      "const readline = require('node:readline');",
      "readline.createInterface({input:process.stdin}).on('line', line => { const m=JSON.parse(line); if(m.id===1) console.log(JSON.stringify({id:1,result:{}})); if(m.id===2) console.log(JSON.stringify({id:2,error:{code:-32601,message:'Method not found'}})); });",
    ].join("\n"));
    chmodSync(stub, 0o700);
    const unsupported = await defaultCodexResetLimits(5_000, stub)(join(r.homes, "reset"), "fixed-key");
    assert.equal(unsupported.ok, false);
    if (!unsupported.ok) {
      assert.equal(unsupported.code, "provider_unsupported");
      assert.match(unsupported.error, /update Codex/);
    }

    const writeConsumeErrorStub = (code: number, message: string) => {
      writeFileSync(stub, [
        "#!/usr/bin/env node",
        "const readline = require('node:readline');",
        `const error = ${JSON.stringify({ code, message })};`,
        "readline.createInterface({input:process.stdin}).on('line', line => { const m=JSON.parse(line); if(m.id===1) console.log(JSON.stringify({id:1,result:{}})); if(m.id===2) console.log(JSON.stringify({id:2,error})); });",
      ].join("\n"));
      chmodSync(stub, 0o700);
    };
    writeConsumeErrorStub(-32602, "Invalid params");
    const refused = await defaultCodexResetLimits(5_000, stub)(join(r.homes, "reset"), "fixed-key");
    assert.equal(refused.ok, false);
    if (!refused.ok) assert.equal(refused.code, "provider_refused");
    writeConsumeErrorStub(-32603, "Internal authentication refresh failed after dispatch");
    const ambiguous = await defaultCodexResetLimits(5_000, stub)(join(r.homes, "reset"), "fixed-key");
    assert.equal(ambiguous.ok, false);
    if (!ambiguous.ok) assert.equal(ambiguous.code, "provider_outcome_uncertain");

    writeFileSync(stub, "#!/usr/bin/env node\nprocess.stdout.write('null\\n'); process.stdin.destroy();\n");
    chmodSync(stub, 0o700);
    const malformed = await defaultCodexResetLimits(5_000, stub)(join(r.homes, "reset"), "fixed-key");
    assert.equal(malformed.ok, false);
    if (!malformed.ok) assert.match(malformed.error, /non-object JSON-RPC frame|exited before reset completed/);

    writeStub("reset");
    writeFileSync(stub, readFileSync(stub, "utf8").replace("availableCount:0", "availableCount:0.5"));
    const invalidCreditCount = await defaultCodexResetLimits(5_000, stub)(join(r.homes, "reset"), "fixed-key");
    assert.equal(invalidCreditCount.ok, false);
    if (!invalidCreditCount.ok) assert.match(invalidCreditCount.error, /invalid rateLimitResetCredits/);
  } finally {
    r.cleanup();
  }
});

test("limits.1: fetch writes the table (claude via the home token + injected usage transport, codex via the injected app-server transport); failures = unreadable rows; auth failure → auth_needed, recovery → ok", async () => {
  const r = rig();
  try {
    const usageCalls: string[] = [];
    const codexCalls: string[] = [];
    let claudeFail: string | null = null;
    const svc = service(r, {
      fetchers: {
        claudeUsage: async (token) => {
          usageCalls.push(token);
          if (claudeFail) throw new Error(claudeFail);
          return { five_hour: { utilization: 12, resets_at: "2026-06-10T14:00:00Z" }, seven_day: { utilization: 40, resets_at: "2026-06-15T00:00:00Z" }, limits: [{ kind: "weekly_scoped", percent: 66, scope: { model: { display_name: "Fable" } } }] };
        },
        codexRateLimits: async (home) => {
          codexCalls.push(home);
          return { ok: true, limits: { primary: { usedPercent: 20, windowDurationMins: 300, resetsAt: 1_800_000_000 }, secondary: { usedPercent: 55, windowDurationMins: 10_080 }, planType: "pro" } };
        },
      },
      keychainReader: async () => null,
    });
    const claude = addAccount(r, "claude", "a", { vault: { ".credentials.json": JSON.stringify({ claudeAiOauth: { accessToken: "vault-token", expiresAt: r.now() + HOUR, subscriptionType: "max" } }) } });
    // the HOME's token is fresher than the vault's → it is the one used (home authoritative)
    mkdirSync(claude.homePath, { recursive: true });
    writeFileSync(join(claude.homePath, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "home-token", expiresAt: r.now() + 2 * HOUR, subscriptionType: "max" } }));
    const codex = addAccount(r, "codex", "c");
    const grok = addAccount(r, "grok", "g");
    const rows = await svc.refreshLimits();
    assert.deepEqual(usageCalls, ["home-token"]);
    assert.deepEqual(codexCalls, [codex.homePath]);
    const byId = new Map(rows.map((x) => [x.account, x]));
    const c = byId.get(claude.id)!;
    assert.equal(c.readable, true);
    assert.equal(c.plan, "max");
    assert.equal(c.fiveHourPct, 12);
    assert.equal(c.weeklyPct, 40);
    assert.equal(c.fableWeeklyPct, 66);
    assert.equal(c.weeklyResetsAt, Date.parse("2026-06-15T00:00:00Z"));
    const x = byId.get(codex.id)!;
    assert.equal(x.readable, true);
    assert.equal(x.plan, "pro");
    assert.equal(x.fiveHourPct, 20);
    assert.equal(x.weeklyPct, 55);
    const g = byId.get(grok.id)!;
    assert.equal(g.readable, false);
    assert.equal(g.unreadableReason, "auth_expired");
    assert.match(g.error ?? "", /no Grok OAuth credential/);
    assert.equal(r.store.getAccountLimits(claude.id)?.weeklyPct, 40, "table row written");
    // a REAL auth failure sets auth_needed; a later readable probe clears it
    claudeFail = "/api/oauth/usage: HTTP 401 — OAuth access token has been revoked";
    await svc.refreshLimits([claude.id]);
    assert.equal(r.store.getAccount(claude.id)?.status, "auth_needed");
    assert.equal(r.store.getAccountLimits(claude.id)?.readable, false);
    claudeFail = null;
    await svc.refreshLimits([claude.id]);
    assert.equal(r.store.getAccount(claude.id)?.status, "ok");
    // A transient transport error is not an auth failure and cannot erase the
    // readable snapshot that the selector and mirror already have.
    claudeFail = "fetch failed";
    const lastGood = r.store.getAccountLimits(claude.id)!;
    await svc.refreshLimits([claude.id]);
    assert.equal(r.store.getAccount(claude.id)?.status, "ok");
    assert.deepEqual(r.store.getAccountLimits(claude.id), lastGood);
    assert.ok(r.log.some((line) => line.includes(`account.limits.transient_failure account=${claude.id}`)));
    // an expired token is unreadable without a network call
    claudeFail = null;
    writeFileSync(join(claude.homePath, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "old", expiresAt: r.now() - 1 } }));
    rmSync(join(r.vault, "claude", claude.id, ".credentials.json"));
    const before = usageCalls.length;
    await svc.refreshLimits([claude.id]);
    assert.equal(usageCalls.length, before);
    assert.match(r.store.getAccountLimits(claude.id)?.error ?? "", /expired/);
    assert.equal(r.store.getAccountLimits(claude.id)?.unreadableReason, "auth_expired");
    assert.equal(r.store.getAccount(claude.id)?.status, "ok", "expiry alone is not proof that the refresh chain is invalid");
  } finally {
    r.cleanup();
  }
});

const AGY_AUTH = ".gemini/antigravity-cli/honeybee-auth.json";
const AGY_TOKEN = ".gemini/antigravity-cli/antigravity-oauth-token";
const AGY_ADC = ".config/gcloud/application_default_credentials.json";

function agyToken(expiresAt: number, refresh = "agy-refresh-SENTINEL"): string {
  return JSON.stringify({ access_token: `agy-access-${expiresAt}`, token_type: "Bearer", refresh_token: refresh, expiry: new Date(expiresAt).toISOString() });
}

function agyHome(account: AccountRow, files: Record<string, string>): void {
  for (const [rel, raw] of Object.entries(files)) {
    mkdirSync(dirname(join(account.homePath, rel)), { recursive: true });
    writeFileSync(join(account.homePath, rel), raw, { mode: 0o600 });
  }
}

test("limits.agy: background refreshes run only the /usage probe, never the sign-in check; one sign-in check runs on an explicit verify; signed out sets auth_needed; a missing token is absent", async () => {
  const r = rig({ accounts: { limitsRefreshMs: 1000 } });
  try {
    let answer: "signed_in" | "signed_out" | "unavailable" = "signed_in";
    const checks: Array<Record<string, string>> = [];
    const usage: Array<Record<string, string>> = [];
    const svc = service(r, {
      agySignInCheck: async (env) => { checks.push(env); return answer; },
      agyUsageProbe: async (env) => { usage.push(env); return { readable: false, unreadableReason: "unsupported", error: "agy reports no quota for this account" }; },
    });
    const account = addAccount(r, "agy", "personal", { status: "auth_needed", vault: { [AGY_AUTH]: '{"method":"oauth-personal"}', [AGY_TOKEN]: agyToken(r.now() + 3_600_000) } });
    assert.equal(svc.homeEnvOf(account).HOME, account.homePath);
    assert.equal(svc.homeEnvOf(account).AGY_CLI_FORCE_FILE_TOKEN_STORAGE, "1");
    assert.equal(svc.homeEnvOf(account).GEMINI_API_KEY, "");
    assert.equal(svc.homeEnvOf(account).SSH_CONNECTION, undefined);
    assert.deepEqual(svc.credentialEnvOf(account), {});
    assert.equal(svc.credentialProbeOf("agy"), "credential_file");
    assert.equal(svc.credentialed(account), true);

    const [fromVault] = await svc.refreshLimits([account.id]);
    assert.equal(fromVault?.unreadableReason, "unsupported");
    assert.equal(checks.length + usage.length, 0, "a vault-only account is not run");
    assert.equal(r.store.getAccount(account.id)?.status, "ok");

    agyHome(account, { [AGY_AUTH]: '{"method":"oauth-personal"}', [AGY_TOKEN]: agyToken(r.now() + 3_600_000) });
    const [fileOnly] = await svc.refreshLimits([account.id]);
    assert.equal(fileOnly?.unreadableReason, "unsupported");
    assert.equal(usage.length, 1, "a populated home runs the /usage probe");
    assert.equal(usage[0]?.HOME, account.homePath);
    for (let sweep = 0; sweep < 3; sweep++) {
      r.setNow(r.now() + 60_001);
      svc.periodicRefreshTick();
      await waitFor(() => (r.store.getAccountLimits(account.id)?.fetchedAt ?? 0) >= r.now() ? true : null, `periodic sweep ${sweep}`, 2000);
    }
    assert.equal(checks.length, 0, "the periodic limits sweep never runs agy's sign-in check");
    assert.equal(usage.length, 4, "each sweep past the one-minute floor runs /usage once");

    const verified = await svc.verifyCredentials(r.store.getAccount(account.id)!);
    assert.equal(checks.length, 1, "an explicit verify runs exactly one sign-in check");
    assert.equal(checks.at(-1)?.HOME, account.homePath);
    assert.equal(checks.at(-1)?.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, "1");
    assert.equal(verified.account.status, "ok");

    answer = "signed_out";
    const signedOut = await svc.verifyCredentials(r.store.getAccount(account.id)!);
    assert.equal(checks.length, 2);
    assert.equal(signedOut.outcome, "auth_needed");
    assert.equal(r.store.getAccount(account.id)?.status, "auth_needed");
    assert.match(r.store.getAccount(account.id)?.statusReason ?? "", /signed out/);
    await svc.refreshLimits([account.id]);
    assert.equal(checks.length, 2, "a later background refresh still does not run agy");

    answer = "signed_in";
    rmSync(join(account.homePath, AGY_TOKEN));
    rmSync(join(r.vault, "agy", account.id, AGY_TOKEN));
    const missing = await svc.verifyCredentials(r.store.getAccount(account.id)!);
    assert.equal(missing.account.status, "auth_needed");
    assert.equal(svc.credentialState(r.store.getAccount(account.id)!), "invalid");
  } finally {
    r.cleanup();
  }
});

test("accounts.agy: API-key and Agent Platform accounts reach the spawn only as runtime env, never in the home env", () => {
  const r = rig();
  try {
    const svc = service(r);
    const key = addAccount(r, "agy", "key", { vault: { [AGY_AUTH]: "{}" } });
    agyHome(key, { [AGY_AUTH]: JSON.stringify({ method: "gemini-api-key", apiKey: "AIza-SENTINEL" }) });
    assert.deepEqual(svc.credentialEnvOf(key), { HIVE_AGY_AUTH_METHOD: "gemini-api-key", GEMINI_API_KEY: "AIza-SENTINEL" });
    assert.equal(svc.homeEnvOf(key).GEMINI_API_KEY, "");
    const vertex = addAccount(r, "agy", "vertex", { vault: { [AGY_AUTH]: "{}" } });
    agyHome(vertex, { [AGY_AUTH]: JSON.stringify({ method: "agent-platform", project: "my-proj-1", location: "global" }), [AGY_ADC]: "{}" });
    assert.deepEqual(svc.credentialEnvOf(vertex), {
      HIVE_AGY_AUTH_METHOD: "agent-platform",
      GOOGLE_CLOUD_PROJECT: "my-proj-1",
      GOOGLE_CLOUD_LOCATION: "global",
      GOOGLE_APPLICATION_CREDENTIALS: join(vertex.homePath, AGY_ADC),
    });
    assert.equal(svc.credentialState(vertex), "present");
    rmSync(join(vertex.homePath, AGY_ADC));
    rmSync(join(r.vault, "agy", vertex.id, AGY_AUTH));
    assert.equal(svc.credentialState(vertex), "invalid");
  } finally {
    r.cleanup();
  }
});

test("placement.agy: automatic placement picks a usable agy account, skips one needing a login or missing its sign-in, and round-robin rotates", () => {
  const r = rig();
  try {
    const svc = service(r);
    const oauth = { [AGY_AUTH]: '{"method":"oauth-personal"}', [AGY_TOKEN]: agyToken(r.now() + 3_600_000) };
    const a = addAccount(r, "agy", "a", { vault: oauth });
    const b = addAccount(r, "agy", "b", { vault: { [AGY_AUTH]: JSON.stringify({ method: "gemini-api-key", apiKey: "AIza-SENTINEL" }) } });
    const broken = addAccount(r, "agy", "c", { vault: { [AGY_AUTH]: '{"method":"oauth-personal"}' } });
    const signedOut = addAccount(r, "agy", "d", { status: "auth_needed", vault: oauth });
    const picked = svc.pick("agy");
    assert.ok(picked.ok);
    assert.ok([a.id, b.id].includes(picked.account.id));
    const seen = new Set<string>();
    for (let i = 0; i < 4; i++) {
      const next = svc.pickRoundRobin("agy");
      assert.ok(next.ok);
      seen.add(next.account.id);
    }
    assert.deepEqual([...seen].sort(), [a.id, b.id].sort());
    assert.ok(!seen.has(broken.id) && !seen.has(signedOut.id));
    assert.equal(svc.pick("agy", { onlyAccountIds: new Set([signedOut.id]) }).ok, false);
    const rotated = svc.pick("agy", { excludeAccountIds: new Set([picked.account.id]) });
    assert.ok(rotated.ok);
    assert.notEqual(rotated.account.id, picked.account.id);
  } finally {
    r.cleanup();
  }
});

test("lease.agy: OAuth leases ship the sign-in access-only; a near-expiry token is refreshed by agy itself; each new credential is a new generation", async () => {
  const r = rig();
  try {
    let refreshedTo = 0;
    const svc = service(r, {
      agySignInCheck: async (env) => {
        const path = join(env.HOME!, AGY_TOKEN);
        const stale = JSON.parse(readFileSync(path, "utf8")) as { expiry: string };
        assert.ok(Date.parse(stale.expiry) < r.now(), "the refresh copy is expired so agy refreshes it");
        assert.equal(env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, "1");
        refreshedTo = r.now() + 3_600_000;
        writeFileSync(path, agyToken(refreshedTo));
        return "signed_in";
      },
    });
    const account = addAccount(r, "agy", "personal", { vault: { [AGY_AUTH]: '{"method":"oauth-personal"}' } });
    agyHome(account, { [AGY_AUTH]: '{"method":"oauth-personal"}', [AGY_TOKEN]: agyToken(r.now() + 3_000_000) });

    const first = await svc.mintLease(account);
    assert.deepEqual(first.files.map((f) => f.homeRelPath), [AGY_AUTH, AGY_TOKEN]);
    const shipped = JSON.parse(Buffer.from(first.files[1]!.contentB64, "base64").toString("utf8")) as Record<string, unknown>;
    assert.equal(shipped.refresh_token, "");
    assert.equal(shipped.access_token, `agy-access-${r.now() + 3_000_000}`);
    assert.equal(first.expiresAt, Math.floor((r.now() + 3_000_000) / 1000));
    assert.equal(first.generation, 1);
    assert.equal(refreshedTo, 0, "a fresh token is shipped as is");
    assert.equal((await svc.mintLease(account)).generation, 1, "an unchanged credential keeps its generation");

    agyHome(account, { [AGY_TOKEN]: agyToken(r.now() + 60_000) });
    const renewed = await svc.mintLease(account);
    assert.ok(refreshedTo > 0);
    assert.equal(renewed.expiresAt, Math.floor(refreshedTo / 1000));
    assert.equal(renewed.generation, 2);
    assert.equal(JSON.parse(readFileSync(join(account.homePath, AGY_TOKEN), "utf8")).refresh_token, "agy-refresh-SENTINEL", "the home keeps its refresh grant");
    assert.equal(readFileSync(join(r.vault, "agy", account.id, AGY_TOKEN), "utf8"), readFileSync(join(account.homePath, AGY_TOKEN), "utf8"));
    assert.ok(r.log.some((line) => line === `account.agy.refreshed account=${account.id}`));
    assert.doesNotMatch(r.log.join("\n"), /SENTINEL|agy-access/);
  } finally {
    r.cleanup();
  }
});

test("lease.agy: a signed-out refresh sets auth_needed and refuses the lease; API-key and service-account leases ship their files; user ADC is refused", async () => {
  const r = rig();
  try {
    const svc = service(r, { agySignInCheck: async () => "signed_out" });
    const oauth = addAccount(r, "agy", "revoked", { vault: { [AGY_AUTH]: '{"method":"oauth-personal"}' } });
    agyHome(oauth, { [AGY_AUTH]: '{"method":"oauth-personal"}', [AGY_TOKEN]: agyToken(r.now() + 30_000) });
    await assert.rejects(() => svc.mintLease(oauth), (error: Error & { code?: string }) => error.code === "credential_login_required");
    assert.equal(r.store.getAccount(oauth.id)?.status, "auth_needed");

    const leased = addAccount(r, "agy", "nogrant", { vault: { [AGY_AUTH]: '{"method":"oauth-personal"}' } });
    agyHome(leased, { [AGY_AUTH]: '{"method":"oauth-personal"}', [AGY_TOKEN]: agyToken(r.now() - 1000, "") });
    assert.equal(svc.credentialState(leased), "expired");

    const key = addAccount(r, "agy", "key", { vault: { [AGY_AUTH]: "{}" } });
    agyHome(key, { [AGY_AUTH]: JSON.stringify({ method: "gemini-api-key", apiKey: "AIza-SENTINEL" }) });
    const keyLease = await svc.mintLease(key);
    assert.deepEqual(keyLease.files.map((f) => f.homeRelPath), [AGY_AUTH]);
    assert.equal(keyLease.expiresAt, undefined);
    assert.equal(keyLease.generation, 1);

    const sa = addAccount(r, "agy", "sa", { vault: { [AGY_AUTH]: "{}" } });
    const serviceAccount = { type: "service_account", client_email: "x@p.iam.gserviceaccount.com", private_key: "-----BEGIN PRIVATE KEY-----SENTINEL", token_uri: "https://oauth2.googleapis.com/token" };
    agyHome(sa, { [AGY_AUTH]: JSON.stringify({ method: "agent-platform", project: "my-proj-1", location: "global" }), [AGY_ADC]: JSON.stringify(serviceAccount) });
    assert.deepEqual((await svc.mintLease(sa)).files.map((f) => f.homeRelPath), [AGY_AUTH, AGY_ADC]);

    const user = addAccount(r, "agy", "user-adc", { vault: { [AGY_AUTH]: "{}" } });
    agyHome(user, { [AGY_AUTH]: JSON.stringify({ method: "agent-platform", project: "my-proj-1", location: "global" }), [AGY_ADC]: JSON.stringify({ type: "authorized_user", refresh_token: "r" }) });
    await assert.rejects(() => svc.mintLease(user), (error: Error & { code?: string }) => error.code === "lease_unsupported");
    assert.doesNotMatch(r.log.join("\n"), /SENTINEL/);
  } finally {
    r.cleanup();
  }
});

test("lease.agy.apy142: 20m ship floor, minTtlMs refresh threshold, refresh_token preservation, vault fallback, and home/health honesty", async () => {
  const r = rig();
  try {
    let refreshCalls = 0;
    let nextExpiryMs = 0;
    let omitRefreshOnWrite = false;
    const seenEnvs: Array<Record<string, string>> = [];
    const svc = service(r, {
      agySignInCheck: async (env) => {
        refreshCalls += 1;
        seenEnvs.push(env);
        const path = join(env.HOME!, AGY_TOKEN);
        const body = omitRefreshOnWrite
          ? JSON.stringify({ access_token: `agy-access-${nextExpiryMs}`, token_type: "Bearer", expiry: new Date(nextExpiryMs).toISOString() })
          : agyToken(nextExpiryMs);
        writeFileSync(path, body);
        return "signed_in";
      },
    });

    // 1. At 15 min remaining (below 20m floor), mintLease refreshes and preserves refresh_token even when refresher omits it.
    const account = addAccount(r, "agy", "personal", { vault: { [AGY_AUTH]: '{"method":"oauth-personal"}' } });
    agyHome(account, { [AGY_AUTH]: '{"method":"oauth-personal"}', [AGY_TOKEN]: agyToken(r.now() + 15 * 60_000) });
    omitRefreshOnWrite = true;
    nextExpiryMs = r.now() + 60 * 60_000;
    const at15m = await svc.mintLease(account);
    assert.equal(refreshCalls, 1, "15 min remaining must refresh before shipping");
    assert.equal(seenEnvs[0]?.GEMINI_API_KEY, "", "competing Google key is scrubbed");
    assert.equal(at15m.expiresAt, Math.floor(nextExpiryMs / 1000));
    const shipped15m = JSON.parse(Buffer.from(at15m.files[1]!.contentB64, "base64").toString("utf8")) as Record<string, unknown>;
    assert.equal(shipped15m.refresh_token, "", "shipped lease blanks refresh_token");
    assert.equal(JSON.parse(readFileSync(join(account.homePath, AGY_TOKEN), "utf8")).refresh_token, "agy-refresh-SENTINEL", "home preserves refresh_token even when refresher omitted it");
    assert.equal(JSON.parse(readFileSync(join(r.vault, "agy", account.id, AGY_TOKEN), "utf8")).refresh_token, "agy-refresh-SENTINEL", "vault preserves refresh_token");

    // 2. At 25 min remaining with minTtlMs=30m, mintLease honors minTtlMs and refreshes.
    omitRefreshOnWrite = false;
    agyHome(account, { [AGY_TOKEN]: agyToken(r.now() + 25 * 60_000) });
    writeFileSync(join(r.vault, "agy", account.id, AGY_TOKEN), agyToken(r.now() + 25 * 60_000));
    nextExpiryMs = r.now() + 60 * 60_000;
    const withMinTtl = await svc.mintLease(account, { minTtlMs: 30 * 60_000 });
    assert.equal(refreshCalls, 2, "minTtlMs=30m triggers refresh at 25m remaining");
    assert.equal(withMinTtl.expiresAt, Math.floor(nextExpiryMs / 1000));

    // 3. Refresher returning a token <= 20m TTL is rejected as unavailable.
    agyHome(account, { [AGY_TOKEN]: agyToken(r.now() + 10 * 60_000) });
    writeFileSync(join(r.vault, "agy", account.id, AGY_TOKEN), agyToken(r.now() + 10 * 60_000));
    nextExpiryMs = r.now() + 15 * 60_000;
    await assert.rejects(() => svc.mintLease(account), (error: Error & { code?: string }) => error.code === "lease_unavailable");

    // 4. Vault holds a fresher valid OAuth token than home -> mintLease picks the fresher vault copy without refreshing.
    const vaultFresher = addAccount(r, "agy", "vault-fresher", {
      vault: { [AGY_AUTH]: '{"method":"oauth-personal"}', [AGY_TOKEN]: agyToken(r.now() + 50 * 60_000) },
    });
    agyHome(vaultFresher, { [AGY_AUTH]: '{"method":"oauth-personal"}', [AGY_TOKEN]: agyToken(r.now() + 10 * 60_000) });
    const callsBeforeVault = refreshCalls;
    const fromVault = await svc.mintLease(vaultFresher);
    assert.equal(refreshCalls, callsBeforeVault, "fresher vault copy satisfies floor without refresh");
    assert.equal(fromVault.expiresAt, Math.floor((r.now() + 50 * 60_000) / 1000));

    // 5. Local agy OAuth account with no refresh_token (even with future expiry) is expired + unverified + attention set.
    const noRefresh = addAccount(r, "agy", "local-norefresh", { vault: { [AGY_AUTH]: '{"method":"oauth-personal"}' } });
    r.store.recordAccountLogin(noRefresh.id, r.now() - 1000);
    agyHome(noRefresh, { [AGY_AUTH]: '{"method":"oauth-personal"}', [AGY_TOKEN]: agyToken(r.now() + 40 * 60_000, "") });
    const localRow = r.store.getAccount(noRefresh.id)!;
    assert.equal(svc.credentialState(localRow), "expired");
    assert.equal(svc.homeCredentialState(localRow), "expired");
    assert.equal(svc.credentialHealthOf(localRow), "unverified");
    assert.equal(svc.mirrorRow(localRow).attention?.code, "account_credential_expired");

    // 6. Corrupt/unparseable agy OAuth token file is invalid + unverified + attention set.
    const corrupt = addAccount(r, "agy", "corrupt", { vault: { [AGY_AUTH]: '{"method":"oauth-personal"}' } });
    r.store.recordAccountLogin(corrupt.id, r.now() - 1000);
    agyHome(corrupt, { [AGY_AUTH]: '{"method":"oauth-personal"}', [AGY_TOKEN]: "{not-valid-json" });
    const corruptRow = r.store.getAccount(corrupt.id)!;
    assert.equal(svc.credentialState(corruptRow), "invalid");
    assert.equal(svc.homeCredentialState(corruptRow), "absent");
    assert.equal(svc.credentialHealthOf(corruptRow), "unverified");
    assert.equal(svc.mirrorRow(corruptRow).attention?.code, "account_credential_invalid");

    // 7. Leased agy OAuth account: usable at +10m, expired within 5m buffer (+4m) even before lease window ends.
    const leased = await svc.installLease({
      id: "agy-leased",
      harness: "agy",
      label: "leased",
      shareId: "share-agy-0001",
      authorityNodeId: "authority-test",
      epoch: 1,
      expiresAt: Math.floor((r.now() + 30 * 60_000) / 1000),
      files: [
        { homeRelPath: AGY_AUTH, contentB64: Buffer.from('{"method":"oauth-personal"}', "utf8").toString("base64"), mode: 0o600 },
        { homeRelPath: AGY_TOKEN, contentB64: Buffer.from(agyToken(r.now() + 10 * 60_000, ""), "utf8").toString("base64"), mode: 0o600 },
      ],
    }, (account) => { r.store.setAccountStatus(account.id, "ok"); });
    const leasedOk = r.store.getAccount(leased.account.id)!;
    assert.equal(svc.homeCredentialState(leasedOk), "usable");
    assert.equal(svc.credentialState(leasedOk), "present");
    r.setNow(r.now() + 6 * 60_000); // 4 min remaining (inside 5m buffer)
    assert.equal(svc.homeCredentialState(leasedOk), "expired");
    assert.equal(svc.credentialState(leasedOk), "expired");
    assert.equal(svc.credentialHealthOf(leasedOk), "unverified");
    assert.equal(svc.mirrorRow(leasedOk).attention?.code, "account_credential_expired");
  } finally {
    r.cleanup();
  }
});

test("agy.signInCheck.apy142: scrubs competing Google env and does not hang when a child helper holds stdio open", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-agy-signin-"));
  const prevGemini = process.env.GEMINI_API_KEY;
  try {
    const script = join(dir, "fake-agy");
    const envLog = join(dir, "env.json");
    writeFileSync(
      script,
      `#!${process.execPath}
const { writeFileSync } = require("node:fs");
const { spawn } = require("node:child_process");
writeFileSync(${JSON.stringify(envLog)}, JSON.stringify({
  GEMINI_API_KEY: process.env.GEMINI_API_KEY ?? null,
  GOOGLE_APPLICATION_CREDENTIALS: process.env.GOOGLE_APPLICATION_CREDENTIALS ?? null,
  AGY_CLI_FORCE_FILE_TOKEN_STORAGE: process.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE ?? null,
}));
// Spawn a lingering child holding inherited stdout/stderr open (the execFileP hang bug).
const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: ["ignore", 1, 2] });
child.unref();
process.exit(0);
`,
      { mode: 0o755 },
    );
    process.env.GEMINI_API_KEY = "AIza-COMPETING-SENTINEL";
    const check = defaultAgySignInCheck(script, 5_000);
    const started = Date.now();
    const result = await check({ HOME: dir });
    const elapsed = Date.now() - started;
    assert.equal(result, "signed_in");
    assert.ok(elapsed < 5_000, `sign-in check should settle on exit without waiting for lingering helper (took ${elapsed}ms)`);
    const observed = JSON.parse(readFileSync(envLog, "utf8")) as Record<string, string | null>;
    assert.equal(observed.GEMINI_API_KEY, "", "competing GEMINI_API_KEY from process.env is scrubbed");
    assert.equal(observed.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, "1");
  } finally {
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("limits.muse: the XDG-pair home and auth.json expiry decide credential state; provider limits stay unsupported and expiry drives auth_needed", async () => {
  const r = rig();
  try {
    const svc = service(r);
    const file = "muse/auth.json";
    const doc = (meta: unknown) => JSON.stringify({ schema_version: 1, providers: { meta } });
    const nowSeconds = Math.floor(r.now() / 1000);
    const account = addAccount(r, "muse", "sub", { status: "auth_needed", vault: { [file]: doc({ mechanism: "oauth", access_token: "a", expires_at: nowSeconds + 3600, obtained_via: "device_code" }) } });
    assert.deepEqual(svc.homeEnvOf(account), { XDG_CONFIG_HOME: account.homePath, XDG_DATA_HOME: join(account.homePath, "xdg-data") });
    assert.equal(svc.credentialProbeOf("muse"), "credential_file");
    assert.equal(svc.credentialState(account), "present");

    const [unsupported] = await svc.refreshLimits([account.id]);
    assert.equal(unsupported?.unreadableReason, "unsupported");
    assert.equal(unsupported?.error, "muse has no limits source");
    assert.equal(r.store.getAccount(account.id)?.status, "ok", "a present credential is contrary evidence to auth_needed");
    assert.equal(svc.credentialHealthOf(r.store.getAccount(account.id)!), "unverified");

    seedVault(r, "muse", account.id, { [file]: doc({ mechanism: "oauth", access_token: "a", refresh_token: "r", expires_at: nowSeconds - 60, obtained_via: "device_code" }) });
    assert.equal(svc.credentialState(account), "present", "Muse refreshes an expired access token itself");

    seedVault(r, "muse", account.id, { [file]: doc({ mechanism: "oauth", access_token: "a", expires_at: (nowSeconds - 60) * 1000, obtained_via: "device_code" }) });
    assert.equal(svc.credentialState(account), "expired");
    const readiness = svc.credentialReadiness(r.store.getAccount(account.id)!);
    assert.equal(readiness.ready ? null : readiness.code, "account_credential_expired");
    const expired = await svc.verifyCredentials(r.store.getAccount(account.id)!);
    assert.equal(expired.probe, "credential_file");
    assert.equal(expired.outcome, "auth_needed");
    assert.equal(expired.limits, null);
    assert.equal(r.store.getAccountLimits(account.id)?.unreadableReason, "auth_failed");
    assert.equal(r.store.getAccount(account.id)?.status, "auth_needed");

    mkdirSync(join(account.homePath, "muse"), { recursive: true });
    writeFileSync(join(account.homePath, file), doc({ api_key: "k-123" }));
    assert.equal(svc.credentialState(account), "present", "the home a runtime reads wins over the vault");
    assert.equal(svc.homeCredentialState(account), "usable");
    writeFileSync(join(account.homePath, file), JSON.stringify({ schema_version: 1, providers: {} }));
    assert.equal(svc.credentialState(account), "invalid");
    assert.equal(svc.homeCredentialState(account), "absent");
  } finally {
    r.cleanup();
  }
});

test("limits.muse.observed: usage a Muse runtime observed becomes the readable limits row, dated by observedAtMs; the probe keeps it, a credential loss replaces it", async () => {
  const r = rig();
  try {
    const svc = service(r);
    const file = "muse/auth.json";
    const doc = (meta: unknown) => JSON.stringify({ schema_version: 1, providers: { meta } });
    const account = addAccount(r, "muse", "sub", { vault: { [file]: doc({ api_key: "k-123" }) } });
    const usage = (observedAtMs: number, windowPct: number, weeklyPct: number) => ({
      observedAtMs, tier: "fixture-tier-from-provider",
      window: { usedPercent: windowPct, resetsAtMs: 1791880000000, windowDurationMins: 300 },
      weekly: { usedPercent: weeklyPct, resetsAtMs: 1792300000000 },
    });

    const [placeholder] = await svc.refreshLimits([account.id]);
    assert.equal(placeholder?.unreadableReason, "unsupported", "no observation yet: the unsupported arm stays");

    const observed = svc.observeLimits(account, { observedAt: r.now(), usage: usage(1791870000000, 37, 12) });
    assert.deepEqual(
      [observed?.readable, observed?.fetchedAt, observed?.plan, observed?.fiveHourPct, observed?.fiveHourMinutes, observed?.fiveHourResetsAt, observed?.weeklyPct, observed?.weeklyResetsAt, observed?.weeklyMinutes],
      [true, 1791870000000, "fixture-tier-from-provider", 37, 300, 1791880000000, 12, 1792300000000, null],
    );

    // The probe has no source: it keeps the observation (and its date) instead of "unsupported".
    const [kept] = await svc.refreshLimits([account.id]);
    assert.deepEqual([kept?.readable, kept?.fetchedAt, kept?.fiveHourPct], [true, 1791870000000, 37]);
    assert.equal(r.store.getAccountLimits(account.id)?.readable, true);

    // A replayed or older observation is a quiet no-op.
    assert.equal(svc.observeLimits(account, { observedAt: r.now(), usage: usage(1791870000000, 99, 99) }), null);
    assert.equal(svc.observeLimits(account, { observedAt: r.now(), usage: usage(1791860000000, 99, 99) }), null);
    assert.equal(r.store.getAccountLimits(account.id)?.fiveHourPct, 37);

    // A quota-exhausted turn marks the window whose reset it names, dated when it was seen.
    const exhausted = svc.observeLimits(account, { observedAt: 1791872000000, quota: { limitKind: "tierLimit", resetsAtMs: 1791880000000 } });
    assert.deepEqual([exhausted?.fetchedAt, exhausted?.fiveHourPct, exhausted?.weeklyPct], [1791872000000, 100, 12]);
    assert.equal(svc.observeLimits(account, { observedAt: 1791873000000, quota: { limitKind: "tierLimit", resetsAtMs: 1700000000000 } }), null);

    const newer = svc.observeLimits(account, { observedAt: r.now(), usage: usage(1791875000000, 104, 19) });
    assert.deepEqual([newer?.fetchedAt, newer?.fiveHourPct, newer?.weeklyPct], [1791875000000, 104, 19]);
    assert.ok(r.log.some((line) => line.includes(`account.limits account=${account.id} readable=true observed=usage plan="fixture-tier-from-provider"`)));

    // Only Muse observations are read.
    const codex = addAccount(r, "codex", "c");
    assert.equal(svc.observeLimits(codex, { observedAt: r.now(), usage: usage(1791875000000, 1, 1) }), null);

    // A credential that is gone is newer evidence than any observation.
    rmSync(join(r.vault, "muse", account.id), { recursive: true, force: true });
    const [lost] = await svc.refreshLimits([account.id]);
    assert.equal(lost?.unreadableReason, "auth_failed");
    assert.equal(r.store.getAccountLimits(account.id)?.readable, false);
  } finally {
    r.cleanup();
  }
});

test("muse.darwin: one Keychain login per macOS user — a Muse account is held, captured and leased there but never ready, selected or activated into a home", async () => {
  const r = rig();
  try {
    const file = "muse/auth.json";
    const doc = JSON.stringify({ schema_version: 1, providers: { meta: { api_key: "k-123" } } });
    const account = addAccount(r, "muse", "mac", { vault: { [file]: doc } });
    mkdirSync(join(account.homePath, "muse"), { recursive: true });
    writeFileSync(join(account.homePath, file), doc);
    const reason = /one login per macOS user in the Keychain.*run Muse on a Linux node/;

    const linux = service(r);
    assert.equal(linux.isolationRefusal("muse"), null);
    assert.deepEqual(linux.readiness(account), { ready: true });
    assert.equal(linux.pick("muse").ok, true);

    const mac = service(r, { platform: "darwin" });
    assert.match(mac.isolationRefusal("muse") ?? "", reason);
    assert.equal(mac.isolationRefusal("claude"), null, "only a recipe that says so is unisolated");
    for (const readiness of [mac.readiness(account), mac.credentialReadiness(account)]) {
      assert.equal(readiness.ready ? null : readiness.code, "account_unavailable");
      assert.match(readiness.ready ? "" : readiness.message, reason);
    }
    for (const pick of [mac.pick("muse"), mac.pickRoundRobin("muse")]) {
      assert.equal(pick.ok ? null : pick.code, "no_accounts", "auto and rr never select it");
      assert.match(pick.ok ? "" : pick.message, reason);
    }
    const admission = mac.admitNewWork("muse", { operation: "spawn", requestKey: "k" });
    assert.equal(admission.ok ? null : admission.code, "account_unavailable");
    const lease = await mac.mintLease(account);
    assert.deepEqual(lease.files.map((f) => f.homeRelPath), ["muse/auth.json"]);
    rmSync(join(r.vault, "muse", account.id), { recursive: true });
    const captured = await mac.captureAccount(account);
    assert.deepEqual(captured.captured, ["muse/auth.json"]);
    assert.equal(readFileSync(join(r.vault, "muse", account.id, file), "utf8"), doc);
    rmSync(join(account.homePath, "muse"), { recursive: true });
    await assert.rejects(mac.activateForSpawn(account, { cwd: r.dir }), reason);
    assert.equal(existsSync(join(account.homePath, file)), false);
  } finally {
    r.cleanup();
  }
});

test("muse.expiry: an OAuth login whose access token passed expires_at is expired where nothing can refresh it (darwin), and the limits probe then marks it auth_needed", async () => {
  const r = rig();
  try {
    const file = "muse/auth.json";
    const expiresAt = Math.floor(r.now() / 1000) + 3600;
    const doc = JSON.stringify({ schema_version: 1, providers: { meta: { mechanism: "oauth", access_token: "DUMMY-A", refresh_token: "DUMMY-R", expires_at: expiresAt, obtained_via: "device_code" } } });
    const account = addAccount(r, "muse", "held", { vault: { [file]: doc } });
    const linux = service(r);
    const mac = service(r, { platform: "darwin" });
    assert.equal(linux.credentialState(account), "present");
    assert.equal(mac.credentialState(account), "present");

    r.setNow(r.now() + 3600_000);
    assert.equal(linux.credentialState(account), "present", "on Linux Muse refreshes it on its next run");
    assert.equal(mac.credentialState(account), "expired", "on the Mac nothing refreshes it");
    await assert.rejects(mac.mintLease(account), (err: unknown) => err instanceof LeaseRefusal && err.code === "lease_unavailable");
    const [limits] = await mac.refreshLimits([account.id]);
    assert.equal(limits?.unreadableReason, "auth_failed");
    assert.equal(r.store.getAccount(account.id)?.status, "auth_needed");
    assert.match(r.store.getAccount(account.id)?.statusReason ?? "", /muse credential is expired/);
  } finally {
    r.cleanup();
  }
});

test("muse.keychain: an auth.json that only points at the OS keychain is a present login that is never captured, imported or leased", async () => {
  const r = rig();
  try {
    const svc = service(r);
    const file = "muse/auth.json";
    const pointer = JSON.stringify({ schema_version: 2, providers: { meta: { mechanism: "oauth", obtained_via: "device_code", storage: "keychain", expires_at: 4102444800000 } } });
    const account = r.store.createAccount({ id: "muse-local", harness: "muse", homePath: join(r.homes, "muse-local"), label: "local", penalty: 0, status: "ok" });
    writeAt(join(account.homePath, file), pointer);
    assert.equal(svc.credentialState(account), "present");
    assert.equal(svc.homeCredentialState(account), "usable");
    assert.equal(svc.validPrimaryCredential("muse", file, pointer), false);

    await assert.rejects(svc.captureAccount(account), /no valid muse credential/);
    const machine = fakeMachine(r);
    writeAt(join(machine.home, ".config", file), pointer);
    const imported = await svc.importExistingCredentials(account, { env: machine.env, home: machine.home });
    assert.equal(imported.ok, false);
    assert.deepEqual(imported.checked.map((c) => c.state), ["invalid", "missing", "invalid"]);
    assert.equal(existsSync(join(r.vault, "muse", account.id)), false, "the pointer never reaches the vault");
    await assert.rejects(svc.mintLease(account), (err: unknown) => err instanceof LeaseRefusal && err.code === "lease_unsupported" && /storage:"keychain"/.test(err.message));
  } finally {
    r.cleanup();
  }
});

const THIS_MAC = "This Mac: uses your own Muse sign-in (`muse login`) on this computer. Every Muse session on this Mac shares it. Honeybee never copies or changes it.";

function treeOf(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (at: string): void => {
    if (!existsSync(at)) return;
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, entry.name);
      if (entry.isDirectory()) walk(path);
      else out[path.slice(dir.length + 1)] = readFileSync(path, "utf8");
    }
  };
  walk(dir);
  return out;
}

test("muse.native: This Mac — on darwin the machine's own Muse login is the one runnable Muse account; it runs with no home env and is never activated, copied, leased or written", async () => {
  const r = rig();
  try {
    const machine = fakeMachine(r);
    const nativeHome = join(machine.home, ".config");
    const file = "muse/auth.json";
    const mac = service(r, { platform: "darwin", env: machine.env, home: machine.home });
    const linux = service(r, { env: machine.env, home: machine.home });
    assert.equal(mac.nativeHomeOf("muse"), nativeHome);
    assert.equal(service(r, { platform: "darwin", env: { XDG_CONFIG_HOME: join(r.dir, "xdg") }, home: machine.home }).nativeHomeOf("muse"), join(r.dir, "xdg"));
    assert.equal(linux.nativeHomeOf("muse"), null, "Linux isolates Muse accounts; it has no native one");
    assert.equal(mac.nativeHomeOf("claude"), join(machine.home, ".claude"), "H6: every recipe with a vendor home offers the machine's own login as a native account");

    // A Studio-held account (vault only) beside This Mac.
    const held = addAccount(r, "muse", "held", { vault: { [file]: JSON.stringify({ schema_version: 1, providers: { meta: { api_key: "k" } } }) } });
    const native = r.store.createAccount({ id: "muse-this-mac", harness: "muse", homePath: nativeHome, label: "This Mac", penalty: 0, status: "ok", native: true });
    const ordinary = r.store.createAccount({ id: "muse-ordinary", harness: "muse", homePath: nativeHome, label: "ordinary", penalty: 0, status: "ok" });
    assert.deepEqual([mac.isNative(native), mac.isNative(held), mac.isNative(ordinary), linux.isNative(native)], [true, false, false, true]);
    assert.equal(mac.nativeHomeRefusal(native), null);
    assert.equal(mac.nativeAccount("muse")?.id, native.id);

    // Not signed in on this Mac: the account says to run `muse login`.
    assert.equal(mac.credentialState(native), "absent");
    const missing = mac.readiness(native);
    assert.equal(missing.ready ? null : missing.code, "account_credential_missing");
    assert.match(missing.ready ? "" : missing.message, /Run `muse login` in Terminal on this Mac/);
    assert.equal(mac.pick("muse").ok, false);

    // The user's own `muse login`: a Keychain pointer is a present, unverified login.
    writeAt(join(nativeHome, file), JSON.stringify({ schema_version: 2, providers: { meta: { mechanism: "oauth", obtained_via: "device_code", storage: "keychain", expires_at: 1 } } }));
    assert.equal(mac.credentialState(native), "present");
    assert.equal(mac.homeCredentialState(native), "usable");
    assert.equal(mac.credentialHealthOf(native), "unverified");
    assert.deepEqual(mac.readiness(native), { ready: true });
    const heldReady = mac.readiness(held);
    assert.equal(heldReady.ready ? null : heldReady.code, "account_unavailable", "a held account still never runs on the Mac");
    for (const pick of [mac.pick("muse"), mac.pickRoundRobin("muse")]) {
      assert.equal(pick.ok ? pick.account.id : pick.message, native.id, "auto and rr pick only This Mac");
    }
    const admitted = mac.admitNewWork("muse", { operation: "spawn", requestKey: "k" });
    assert.equal(admitted.ok ? admitted.account.id : admitted.message, native.id);
    const onlyHeld = mac.pick("muse", { onlyAccountIds: new Set([held.id]) });
    assert.match(onlyHeld.ok ? "" : onlyHeld.message, /Add This Mac with: hive account add muse --native/);

    // A file login past expiry: the user's own Muse refreshes it, unlike a held one.
    writeAt(join(nativeHome, file), JSON.stringify({ schema_version: 1, providers: { meta: { mechanism: "oauth", access_token: "DUMMY-A", refresh_token: "DUMMY-R", expires_at: 1, obtained_via: "device_code" } } }));
    assert.equal(mac.credentialState(native), "present");

    // It runs as the user's own muse would: no home env, nothing activated, seeded or written.
    r.store.removeAccount(ordinary.id);
    const before = treeOf(machine.home);
    assert.deepEqual(mac.homeEnvOf(native), {});
    assert.deepEqual(mac.credentialEnvOf(native), {});
    assert.deepEqual(await mac.activateForSpawn(native, { cwd: r.dir }), { activated: false, copied: [], reason: "home_populated" });

    // Never leased, captured or restored.
    const refusal = /This Mac is this computer's own muse sign-in; Honeybee never signs it in, copies, leases or changes it/;
    await assert.rejects(mac.mintLease(native), (err: unknown) => err instanceof LeaseRefusal && err.code === "lease_unsupported" && refusal.test(err.message));
    await assert.rejects(mac.captureAccount(native), refusal);
    await assert.rejects(mac.restoreNativeBackup(native.id), refusal);
    assert.deepEqual(treeOf(machine.home), before, "the machine's own Muse files are untouched");
    assert.equal(existsSync(join(r.vault, "muse", native.id)), false, "nothing reaches the vault");

    assert.equal(mac.mirrorRow(native).nativeLogin, THIS_MAC);
    assert.equal(mac.mirrorRow(held).nativeLogin, null);
    assert.equal(mac.mirrorRow(ordinary).nativeLogin, null);
    assert.equal("native" in mac.mirrorRow(native), false);
    assert.match(linux.mirrorRow(native).nativeLogin ?? "", /has no native muse sign-in on this computer; Honeybee will not run it as an ordinary account/);

    // A live session's usage lands on This Mac's limits row and verifies it.
    const row = mac.observeLimits(native, { observedAt: r.now(), usage: { observedAtMs: r.now(), tier: "fixture-tier-from-provider", window: { usedPercent: 21, resetsAtMs: r.now() + HOUR, windowDurationMins: 300 }, weekly: { usedPercent: 4, resetsAtMs: r.now() + DAY } } });
    assert.deepEqual([row?.readable, row?.fiveHourPct, row?.weeklyPct], [true, 21, 4]);
    assert.equal(mac.credentialHealthOf(native), "verified");

    // A run that reported authRequired: the account asks for `muse login` again.
    const rejected = mac.readiness(r.store.setAccountStatus(native.id, "auth_needed", "bee b: authRequired").account);
    assert.equal(rejected.ready ? null : rejected.code, "account_auth_needed");
    assert.match(rejected.ready ? "" : rejected.message, /needs its sign-in\. Run `muse login` in Terminal on this Mac/);
  } finally {
    r.cleanup();
  }
});

test("muse.native.stranded: a native account whose daemon now resolves another muse home stays native and fails closed, never an ordinary account", async () => {
  const r = rig();
  try {
    const machine = fakeMachine(r);
    const nativeHome = join(machine.home, ".config");
    writeAt(join(nativeHome, "muse", "auth.json"), JSON.stringify({ schema_version: 2, providers: { meta: { mechanism: "oauth", obtained_via: "device_code", storage: "keychain", expires_at: 4102444800000 } } }));
    const native = r.store.createAccount({ id: "muse-this-mac", harness: "muse", homePath: nativeHome, label: "This Mac", penalty: 0, status: "ok", native: true });
    const before = treeOf(machine.home);
    const elsewhere = [
      service(r, { platform: "darwin", env: { XDG_CONFIG_HOME: join(r.dir, "other-config") }, home: machine.home }),
      service(r, { platform: "darwin", env: {}, home: join(r.dir, "other-home") }),
    ];
    const stranded = /account muse-this-mac is this computer's own muse sign-in at .*machine-home\/\.config, but the Honeybee daemon now resolves this computer's muse home to .*; Honeybee will not run it as an ordinary account/;
    for (const mac of elsewhere) {
      assert.equal(mac.isNative(native), true);
      assert.match(mac.nativeHomeRefusal(native) ?? "", stranded);
      const ready = mac.readiness(native);
      assert.equal(ready.ready ? null : ready.code, "account_unavailable");
      assert.match(ready.ready ? "" : ready.message, stranded);
      for (const pick of [mac.pick("muse"), mac.pickRoundRobin("muse")]) assert.match(pick.ok ? pick.account.id : pick.message, stranded);
      const admitted = mac.admitNewWork("muse", { operation: "spawn", requestKey: `k-${mac.nativeHomeOf("muse")}` });
      assert.equal(admitted.ok, false);
      assert.deepEqual(mac.homeEnvOf(native), {});
      await assert.rejects(mac.activateForSpawn(native, { cwd: r.dir }), stranded);
      const never = /This Mac is this computer's own muse sign-in; Honeybee never signs it in, copies, leases or changes it/;
      await assert.rejects(mac.captureAccount(native), never);
      await assert.rejects(mac.restoreNativeBackup(native.id), never);
      await assert.rejects(mac.mintLease(native), (err: unknown) => err instanceof LeaseRefusal && never.test(err.message));
      assert.match(mac.foreignHomeRefusal(native, "imports configuration into") ?? "", never);
      assert.equal(mac.mirrorRow(native).nativeLogin, THIS_MAC);
    }
    assert.deepEqual(treeOf(machine.home), before);
    assert.equal(existsSync(join(r.vault, "muse", native.id)), false);
  } finally {
    r.cleanup();
  }
});

test("accounts.foreign-home: capture, config import, backup restore and adoption are refused for a home outside homesDir; homes inside it are unaffected", async () => {
  const r = rig();
  try {
    const svc = service(r);
    const foreignHome = join(r.dir, "machine-codex-home");
    writeAt(join(foreignHome, "auth.json"), JSON.stringify({ tokens: { access_token: "stale", refresh_token: "r", id_token: "i", account_id: "a" } }));
    const foreign = r.store.createAccount({ id: "codex-machine", harness: "codex", homePath: foreignHome, label: "machine" });
    const outside = /account codex-machine's home .*machine-codex-home is outside Honeybee's account homes \(.*homes\); Honeybee never captures credentials from a home it does not own/;
    await assert.rejects(svc.captureAccount(foreign), outside);
    await assert.rejects(svc.restoreNativeBackup(foreign.id), /is outside Honeybee's account homes .*; Honeybee never restores a backup into a home it does not own/);
    assert.match(svc.foreignHomeRefusal(foreign, "imports configuration into") ?? "", /never imports configuration into a home it does not own/);
    const leased = { homeRelPath: "auth.json", mode: 0o600, contentB64: Buffer.from(JSON.stringify({ tokens: { access_token: "leased", id_token: "i", account_id: "a" } })).toString("base64") };
    await assert.rejects(
      svc.installLease({ id: foreign.id, harness: "codex", label: "machine", shareId: "12345678-foreign", authorityNodeId: "peer", epoch: 1, expiresAt: null, files: [leased], adopt: "explicit" }),
      (err: unknown) => err instanceof Error && (err as { code?: string }).code === "account_adopt_refused" && /never moves credentials out of a home it does not own/.test(err.message),
    );
    assert.equal(r.store.getAccount(foreign.id)!.source, "local");
    const sibling = r.store.createAccount({ id: "codex-sibling", harness: "codex", homePath: `${r.homes}-sibling`, label: "sibling" });
    assert.match(svc.foreignHomeRefusal(sibling, "captures credentials from") ?? "", /outside Honeybee's account homes/);
    const escaped = r.store.createAccount({ id: "codex-escaped", harness: "codex", homePath: join(r.homes, "..", "escaped"), label: "escaped" });
    assert.match(svc.foreignHomeRefusal(escaped, "captures credentials from") ?? "", /outside Honeybee's account homes/);
    const root = r.store.createAccount({ id: "codex-root", harness: "codex", homePath: r.homes, label: "root" });
    assert.match(svc.foreignHomeRefusal(root, "captures credentials from") ?? "", /outside Honeybee's account homes/);
    const owned = addAccount(r, "codex", "owned");
    assert.equal(svc.foreignHomeRefusal(owned, "captures credentials from"), null);
    assert.equal(existsSync(join(r.vault, "codex", foreign.id)), false, "nothing captured into the vault");
    assert.ok(readFileSync(join(foreignHome, "auth.json"), "utf8").includes("stale"), "the foreign home is untouched");
  } finally {
    r.cleanup();
  }
});

test("accounts.foreign-home.activation: the vault is never copied into an empty home outside homesDir; auto selection skips it and homes inside it still activate", async () => {
  const r = rig();
  try {
    let seeds = 0;
    const svc = service(r, { gatewayMcpSeeder: async () => { seeds += 1; return { status: "seeded", written: [] }; } });
    const foreignHome = join(r.dir, "machine-codex-home");
    const foreign = r.store.createAccount({ id: "codex-machine", harness: "codex", homePath: foreignHome, label: "machine" });
    seedVault(r, "codex", foreign.id, { "auth.json": JSON.stringify({ tokens: { access_token: "vault", refresh_token: "r", id_token: "i", account_id: "a" } }) });
    await assert.rejects(svc.activateForSpawn(foreign, { cwd: "/tmp/work" }), (err: unknown) =>
      (err as { code?: string }).code === "login_method_unsupported"
      && /^account codex-machine's home .*machine-codex-home is outside Honeybee's account homes \(.*homes\); Honeybee never writes into a home it does not own\.$/.test((err as Error).message));
    assert.equal(existsSync(foreignHome), false, "the foreign home is never created");
    assert.equal(seeds, 0);
    const pick = svc.pick("codex");
    assert.equal(pick.ok, false, "the foreign account is not picked automatically");
    assert.match((pick as { message: string }).message, /codex-machine: home outside Honeybee's account homes/);
    const owned = addAccount(r, "codex", "owned", { vault: { "auth.json": JSON.stringify({ tokens: { access_token: "vault", refresh_token: "r", id_token: "i", account_id: "a" } }) } });
    assert.equal((await svc.activateForSpawn(owned, { cwd: "/tmp/work" })).activated, true);
    assert.ok(existsSync(join(owned.homePath, "auth.json")));
    assert.equal(seeds, 1);
  } finally {
    r.cleanup();
  }
});

test("accounts.foreign-home.gateways: gateway MCP config is never seeded into a populated home outside homesDir; a populated home inside it still converges", async () => {
  const r = rig();
  try {
    const seeded: string[] = [];
    const svc = service(r, { gatewayMcpSeeder: async (homePath) => { seeded.push(homePath); return { status: "seeded", written: ["config.toml"] }; } });
    const foreignHome = join(r.dir, "machine-codex-home");
    writeAt(join(foreignHome, "auth.json"), JSON.stringify({ tokens: { access_token: "home", refresh_token: "r", id_token: "i", account_id: "a" } }));
    writeAt(join(foreignHome, "config.toml"), 'model = "operator-model"\n');
    const foreign = r.store.createAccount({ id: "codex-machine", harness: "codex", homePath: foreignHome, label: "machine" });
    const before = readdirSync(foreignHome).map((name) => [name, readFileSync(join(foreignHome, name), "utf8")]);
    await assert.rejects(svc.activateForSpawn(foreign, { cwd: "/tmp/work" }), (err: unknown) =>
      (err as { code?: string }).code === "login_method_unsupported" && /Honeybee never writes into a home it does not own/.test((err as Error).message));
    assert.deepEqual(seeded, [], "the gateway seeder never runs for the foreign home");
    assert.deepEqual(readdirSync(foreignHome).map((name) => [name, readFileSync(join(foreignHome, name), "utf8")]), before);
    const owned = addAccount(r, "codex", "owned");
    writeAt(join(owned.homePath, "auth.json"), JSON.stringify({ tokens: { access_token: "home", refresh_token: "r", id_token: "i", account_id: "a" } }));
    assert.equal((await svc.activateForSpawn(owned, { cwd: "/tmp/work" })).reason, "home_populated");
    assert.deepEqual(seeded, [owned.homePath]);
  } finally {
    r.cleanup();
  }
});

test("muse.native.env: a native bee's own env cannot redirect where Muse finds its login or config; other accounts keep theirs", () => {
  const r = rig();
  try {
    const machine = fakeMachine(r);
    const mac = service(r, { platform: "darwin", env: machine.env, home: machine.home });
    const native = r.store.createAccount({ id: "muse-this-mac", harness: "muse", homePath: join(machine.home, ".config"), label: "This Mac", penalty: 0, status: "ok", native: true });
    const held = addAccount(r, "muse", "held");
    const env = { HOME: "/x", XDG_CONFIG_HOME: "/x/c", XDG_DATA_HOME: "/x/d", XDG_STATE_HOME: "/x/s", XDG_CACHE_HOME: "/x/k", MUSE_NO_AUTO_UPDATE: "0", TBH_CREDENTIAL_BACKEND: "file", META_API_KEY: "k", MUSE_PROJECTS_HOME: "/x/p", MUSE_AUTH_PATH: "/x/a", MUSE_LOGIN: "1", MUSE_SYNC_UPDATE: "1", MUSE_UPDATE_INTERVAL_SECONDS: "1", MUSE_CHANNEL: "muse-canary", KEEP: "1" };
    assert.deepEqual(mac.nativeBeeEnv(native, env), { KEEP: "1" });
    assert.deepEqual(mac.nativeBeeEnv(held, env), env);
  } finally {
    r.cleanup();
  }
});

test("limits.1a: Codex probes are per-home single-flight; transient failure keeps the last good row while auth failure invalidates it", async () => {
  const r = rig();
  try {
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const account = addAccount(r, "codex", "single");
    const svc = service(r, {
      fetchers: {
        codexRateLimits: async () => {
          calls += 1;
          await gate;
          return { ok: true, limits: { primary: { usedPercent: 14, windowDurationMins: 300 }, secondary: { usedPercent: 22, windowDurationMins: 10_080 } } };
        },
      },
    });
    const first = svc.refreshLimits([account.id]);
    const second = svc.refreshLimits([account.id]);
    await waitFor(() => (calls === 1 ? true : null), "single Codex probe started");
    release();
    const [a, b] = await Promise.all([first, second]);
    assert.equal(calls, 1);
    assert.equal(a[0]?.weeklyPct, 22);
    assert.equal(b[0]?.weeklyPct, 22);

    const lastGood = r.store.getAccountLimits(account.id)!;
    const transientSvc = service(r, {
      fetchers: {
        codexRateLimits: async () => ({ ok: false, unreadableReason: "timeout", error: "probe timed out" }),
      },
    });
    const [preserved] = await transientSvc.refreshLimits([account.id]);
    assert.deepEqual(preserved, lastGood);
    assert.deepEqual(r.store.getAccountLimits(account.id), lastGood);
    assert.equal(r.store.getAccount(account.id)?.status, "ok");

    const authSvc = service(r, {
      fetchers: {
        codexRateLimits: async () => ({ ok: false, unreadableReason: "auth_failed", error: "Unauthorized" }),
      },
    });
    const [invalidated] = await authSvc.refreshLimits([account.id]);
    assert.equal(invalidated?.readable, false);
    assert.equal(invalidated?.weeklyPct, null);
    assert.equal(invalidated?.unreadableReason, "auth_failed");
    assert.equal(r.store.getAccount(account.id)?.status, "auth_needed");
  } finally {
    r.cleanup();
  }
});

test("limits.1aa: concurrent active admissions join one fresh quota probe per account", async () => {
  const r = rig({ accounts: { allocationMode: "active" } });
  try {
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    addAccount(r, "claude", "admission", {
      vault: { ".credentials.json": JSON.stringify({ claudeAiOauth: {
        accessToken: "admission-token", expiresAt: r.now() + DAY, subscriptionType: "max",
      } }) },
    });
    const svc = service(r, {
      fetchers: {
        claudeUsage: async () => {
          calls += 1;
          await gate;
          return { five_hour: { utilization: 5 }, seven_day: { utilization: 10 } };
        },
      },
      keychainReader: async () => null,
    });
    const first = svc.ensureFreshAdmissionLimits("claude");
    const second = svc.ensureFreshAdmissionLimits("claude");
    await waitFor(() => (calls === 1 ? true : null), "single admission quota probe started");
    release();
    await Promise.all([first, second]);
    assert.equal(calls, 1);
  } finally {
    r.cleanup();
  }
});

test("limits.1b: expired Claude chains refresh once, persist home + keychain + vault, and a rejected refresh is typed auth_failed", async () => {
  const r = rig();
  try {
    let refreshCalls = 0;
    const usageCalls: string[] = [];
    const keychainWrites: string[] = [];
    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((resolve) => { releaseRefresh = resolve; });
    const svc = service(r, {
      fetchers: {
        claudeRefresh: async (token) => {
          refreshCalls += 1;
          assert.equal(token, "old-refresh");
          await refreshGate;
          return granted({ accessToken: "new-access", refreshToken: "new-refresh", expiresAt: r.now() + HOUR, scopes: ["user:profile"] });
        },
        claudeUsage: async (token) => {
          usageCalls.push(token);
          return { five_hour: { utilization: 7 }, seven_day: { utilization: 19 } };
        },
      },
      keychainReader: async () => null,
      keychainWriter: async (_home, raw) => { keychainWrites.push(raw); return true; },
    });
    const account = addAccount(r, "claude", "refresh", {
      vault: { ".credentials.json": JSON.stringify({ sibling: { keep: true }, claudeAiOauth: { accessToken: "old-access", refreshToken: "old-refresh", expiresAt: r.now() - 1, subscriptionType: "max" } }) },
    });
    mkdirSync(account.homePath, { recursive: true });
    writeFileSync(join(account.homePath, ".credentials.json"), readFileSync(join(r.vault, "claude", account.id, ".credentials.json"), "utf8"));

    const first = svc.refreshLimits([account.id]);
    const second = svc.refreshLimits([account.id]);
    await waitFor(() => (refreshCalls === 1 ? true : null), "single refresh started");
    releaseRefresh();
    const [a, b] = await Promise.all([first, second]);
    assert.equal(refreshCalls, 1, "rotating refresh token is single-flight per account");
    assert.deepEqual(usageCalls, ["new-access", "new-access"]);
    assert.equal(a[0]?.readable, true);
    assert.equal(b[0]?.unreadableReason, null);
    for (const path of [
      join(account.homePath, ".credentials.json"),
      join(r.vault, "claude", account.id, ".credentials.json"),
    ]) {
      const doc = JSON.parse(readFileSync(path, "utf8")) as { sibling?: { keep?: boolean }; claudeAiOauth?: { accessToken?: string; refreshToken?: string } };
      assert.equal(doc.sibling?.keep, true, "non-OAuth credential siblings survive rotation");
      assert.equal(doc.claudeAiOauth?.accessToken, "new-access");
      assert.equal(doc.claudeAiOauth?.refreshToken, "new-refresh");
    }
    assert.equal(keychainWrites.length, 1);
    assert.match(keychainWrites[0] ?? "", /new-refresh/);

    const live = addAccount(r, "claude", "live", {
      vault: { ".credentials.json": JSON.stringify({ claudeAiOauth: { accessToken: "live-old", refreshToken: "live-refresh", expiresAt: r.now() - 1 } }) },
    });
    const { bee } = r.store.createBee({ name: "live-owner", agent: "claude", substrate: "hsr", cwd: "/tmp", account: live.id });
    r.store.updateRuntimeState(bee.id, 1, "running", { pid: 99, pidStartedAt: 1 });
    let racedRefreshes = 0;
    const liveSvc = service(r, {
      fetchers: { claudeRefresh: async () => { racedRefreshes += 1; return refused; } },
      keychainReader: async () => null,
    });
    const liveRow = (await liveSvc.refreshLimits([live.id]))[0]!;
    assert.equal(racedRefreshes, 0, "the daemon never races a live Claude runtime's rotating refresh token");
    assert.equal(liveRow.unreadableReason, "refresh_deferred", "a stand-down is not an auth failure");
    assert.match(liveRow.error ?? "", /running Claude owns refresh/);
    assert.equal(r.store.getAccount(live.id)?.status, "ok");
    // A stand-down cannot erase last-known-good usage either: with a readable
    // row in place, the deferred fetch keeps it (same rule as transient errors).
    r.store.putAccountLimits(live.id, { readable: true, plan: "max", weekly: { usedPercent: 33 } });
    const kept = (await liveSvc.refreshLimits([live.id]))[0]!;
    assert.equal(kept.readable, true);
    assert.equal(kept.weeklyPct, 33);
    assert.ok(r.log.some((line) => line.includes(`account.limits.transient_failure account=${live.id} reason=refresh_deferred`)));

    const rejected = addAccount(r, "claude", "rejected", {
      vault: { ".credentials.json": JSON.stringify({ claudeAiOauth: { accessToken: "bad-access", refreshToken: "bad-refresh", expiresAt: r.now() - 1 } }) },
    });
    const rejectedSvc = service(r, {
      fetchers: { claudeRefresh: async () => refused },
      keychainReader: async () => null,
    });
    const failed = (await rejectedSvc.refreshLimits([rejected.id]))[0]!;
    assert.equal(failed.readable, false);
    assert.equal(failed.unreadableReason, "auth_failed");
    assert.match(failed.error ?? "", /refresh failed/);
    assert.equal(r.store.getAccount(rejected.id)?.status, "auth_needed");
  } finally {
    r.cleanup();
  }
});

// ---------------------------------------------------------------------------
// HIVE-2: coordinated Claude OAuth recovery when sessions share one account
// ---------------------------------------------------------------------------

/** Seed an expired claude chain into both the vault and the home. */
function seedExpiredClaude(r: Rig, label: string, refreshToken: string | null, opts: { status?: "ok" | "auth_needed" } = {}) {
  const oauth: Record<string, unknown> = { accessToken: "stale-access", expiresAt: r.now() - 1, subscriptionType: "max" };
  if (refreshToken !== null) oauth.refreshToken = refreshToken;
  const account = addAccount(r, "claude", label, { status: opts.status ?? "ok", vault: { ".credentials.json": JSON.stringify({ claudeAiOauth: oauth }) } });
  mkdirSync(account.homePath, { recursive: true });
  writeFileSync(join(account.homePath, ".credentials.json"), readFileSync(join(r.vault, "claude", account.id, ".credentials.json"), "utf8"));
  return account;
}

test("hive2.1: two sessions sharing one account that both failed auth do NOT strand refresh — the daemon takes it over and recovers", async () => {
  const r = rig();
  try {
    let refreshCalls = 0;
    const svc = service(r, {
      fetchers: {
        claudeRefresh: async (token) => {
          refreshCalls += 1;
          assert.equal(token, "stale-refresh");
          return granted({ accessToken: "recovered-access", refreshToken: "rotated-refresh", expiresAt: r.now() + HOUR });
        },
        claudeUsage: async () => ({ five_hour: { utilization: 3 }, seven_day: { utilization: 8 } }),
      },
      keychainReader: async () => null,
    });
    // The account was already flagged auth_needed by the failing sessions.
    const account = seedExpiredClaude(r, "shared", "stale-refresh", { status: "auth_needed" });
    for (const [name, pid] of [["session-a", 101], ["session-b", 102]] as const) {
      const { bee } = r.store.createBee({ name, agent: "claude", substrate: "hsr", cwd: "/tmp", account: account.id });
      r.store.updateRuntimeState(bee.id, 1, "running", { pid, pidStartedAt: 1 });
      r.store.setFlag(bee.id, "auth_needed", "OAuth access token has been revoked");
    }
    const [row] = await svc.refreshLimits([account.id]);
    assert.equal(refreshCalls, 1, "refresh is NOT deferred to sessions that have themselves failed auth");
    assert.equal(row?.readable, true, "the recovered token probes clean");
    assert.equal(r.store.getAccount(account.id)?.status, "ok", "the account recovers instead of stranding indefinitely");
    for (const p of [join(account.homePath, ".credentials.json"), join(r.vault, "claude", account.id, ".credentials.json")]) {
      const doc = JSON.parse(readFileSync(p, "utf8")) as { claudeAiOauth?: { accessToken?: string } };
      assert.equal(doc.claudeAiOauth?.accessToken, "recovered-access", "the rotated chain is persisted");
    }
  } finally {
    r.cleanup();
  }
});

test("hive2.2: a single HEALTHY session still owns refresh even when an unhealthy sibling is present (no regression on rotating tokens)", async () => {
  const r = rig();
  try {
    let refreshCalls = 0;
    const svc = service(r, {
      fetchers: { claudeRefresh: async () => { refreshCalls += 1; return refused; } },
      keychainReader: async () => null,
    });
    const account = seedExpiredClaude(r, "mixed", "stale-refresh");
    // One session is healthy (mid-turn, rotating its own token), one has failed.
    const healthy = r.store.createBee({ name: "healthy", agent: "claude", substrate: "hsr", cwd: "/tmp", account: account.id });
    r.store.updateRuntimeState(healthy.bee.id, 1, "running", { pid: 201, pidStartedAt: 1 });
    const failed = r.store.createBee({ name: "failed", agent: "claude", substrate: "hsr", cwd: "/tmp", account: account.id });
    r.store.updateRuntimeState(failed.bee.id, 1, "running", { pid: 202, pidStartedAt: 1 });
    r.store.setFlag(failed.bee.id, "auth_needed", "revoked");
    const [row] = await svc.refreshLimits([account.id]);
    assert.equal(refreshCalls, 0, "the daemon still defers to the healthy session's rotating refresh chain");
    assert.equal(row?.unreadableReason, "refresh_deferred");
    assert.equal(r.store.getAccount(account.id)?.status, "ok");
  } finally {
    r.cleanup();
  }
});

test("hive2.3: rejected refresh requests login; temporary/timeout refresh keeps last-good and never requests login", async () => {
  const r = rig();
  try {
    // Rejected: the injected refresher returns null (invalid_grant shape).
    const rejectedSvc = service(r, { fetchers: { claudeRefresh: async () => refused }, keychainReader: async () => null });
    const rejected = seedExpiredClaude(r, "rejected", "dead-refresh");
    const [rejRow] = await rejectedSvc.refreshLimits([rejected.id]);
    assert.equal(rejRow?.unreadableReason, "auth_failed");
    assert.match(rejRow?.error ?? "", /refresh failed/);
    assert.equal(r.store.getAccount(rejected.id)?.status, "auth_needed", "a rejected refresh token needs a login");

    // Temporary: the refresher throws (network/timeout). A readable row exists.
    for (const detail of ["fetch failed", "The operation timed out"]) {
      const tempSvc = service(r, {
        fetchers: { claudeRefresh: async () => { throw new Error(detail); } },
        keychainReader: async () => null,
      });
      const temp = seedExpiredClaude(r, `temp-${detail.length}`, "live-refresh");
      const lastGood = r.store.putAccountLimits(temp.id, { readable: true, plan: "max", weekly: { usedPercent: 21 } });
      const [tempRow] = await tempSvc.refreshLimits([temp.id]);
      assert.equal(tempRow?.readable, true, "a temporary error cannot erase the last-known-good snapshot");
      assert.deepEqual(r.store.getAccountLimits(temp.id), lastGood);
      assert.equal(r.store.getAccount(temp.id)?.status, "ok", "a temporary error never requests login");
      assert.ok(r.log.some((line) => line.includes(`account.refresh.temporary account=${temp.id}`)));
    }
  } finally {
    r.cleanup();
  }
});

function sharedKeychain(initial: string) {
  const state: { raw: string; reads: number; mode: "present" | "absent" | "unreadable" | "throws" } = { raw: initial, reads: 0, mode: "present" };
  return {
    state,
    chain: (refreshToken: string, expiresAt: number) => JSON.stringify({ claudeAiOauth: { accessToken: `access-for-${refreshToken}`, refreshToken, expiresAt, subscriptionType: "max" } }),
    opts: {
      keychainReader: async () => { state.reads += 1; if (state.mode === "throws") throw new Error("security failed"); return state.mode === "present" ? state.raw : null; },
      keychainStateReader: async () => {
        state.reads += 1;
        if (state.mode === "throws") throw new Error("security failed");
        return state.mode === "present" ? { status: "present" as const, raw: state.raw } : { status: state.mode };
      },
      keychainWriter: async (_home: string, raw: string) => { state.raw = raw; return true; },
    },
  };
}

test("hon49.1: a refresh rejected because the CLI rotated the shared Keychain chain meanwhile re-reads and retries once with the advanced chain", async () => {
  const r = rig();
  try {
    const account = seedExpiredClaude(r, "rotated", "cli-old");
    const keychain = sharedKeychain(readFileSync(join(account.homePath, ".credentials.json"), "utf8"));
    const sent: string[] = [];
    const svc = service(r, {
      ...keychain.opts,
      fetchers: {
        claudeRefresh: async (token) => {
          sent.push(token);
          if (token === "cli-old") {
            keychain.state.raw = keychain.chain("cli-new", r.now() - 1);
            return refused;
          }
          return granted({ accessToken: "daemon-access", refreshToken: "daemon-refresh", expiresAt: r.now() + HOUR });
        },
        claudeUsage: async () => ({ five_hour: { utilization: 1 }, seven_day: { utilization: 2 } }),
      },
    });
    const [row] = await svc.refreshLimits([account.id]);
    assert.deepEqual(sent, ["cli-old", "cli-new"], "one retry, with the chain the CLI advanced to");
    assert.equal(row?.readable, true);
    assert.equal(r.store.getAccount(account.id)?.status, "ok", "a raced rotation does not hold the account as auth_needed");
    assert.ok(r.log.some(line => line === `account.refresh.retry account=${account.id} reason=chain_advanced`));
    assert.ok(!r.log.some(line => /cli-old|cli-new|daemon-refresh|daemon-access/.test(line)), "no token value reaches the log");
  } finally {
    r.cleanup();
  }
});

test("hon49.2: a rejected refresh whose re-read finds the CLI already holds a fresh chain uses it without another refresh", async () => {
  const r = rig();
  try {
    const account = seedExpiredClaude(r, "cli-refreshed", "cli-old");
    const keychain = sharedKeychain(readFileSync(join(account.homePath, ".credentials.json"), "utf8"));
    const sent: string[] = [];
    const svc = service(r, {
      ...keychain.opts,
      fetchers: {
        claudeRefresh: async (token) => {
          sent.push(token);
          keychain.state.raw = keychain.chain("cli-new", r.now() + HOUR);
          return refused;
        },
        claudeUsage: async (token) => { assert.equal(token, "access-for-cli-new"); return { five_hour: { utilization: 1 }, seven_day: { utilization: 2 } }; },
      },
    });
    const [row] = await svc.refreshLimits([account.id]);
    assert.deepEqual(sent, ["cli-old"]);
    assert.equal(row?.readable, true);
    assert.equal(r.store.getAccount(account.id)?.status, "ok");
  } finally {
    r.cleanup();
  }
});

test("hon49.3: a rejected refresh whose re-read shows the same chain is not retried; a rejected retry is final", async () => {
  const r = rig();
  try {
    const dead = seedExpiredClaude(r, "dead", "dead-refresh");
    const deadKeychain = sharedKeychain(readFileSync(join(dead.homePath, ".credentials.json"), "utf8"));
    const deadSent: string[] = [];
    const deadSvc = service(r, { ...deadKeychain.opts, fetchers: { claudeRefresh: async (token) => { deadSent.push(token); return refused; } } });
    await deadSvc.refreshLimits([dead.id]);
    assert.deepEqual(deadSent, ["dead-refresh"], "an unchanged chain is never replayed");
    assert.equal(r.store.getAccount(dead.id)?.status, "auth_needed");
    assert.ok(!r.log.some(line => line.startsWith(`account.refresh.retry account=${dead.id}`)));

    const churn = seedExpiredClaude(r, "churn", "churn-0");
    const churnKeychain = sharedKeychain(readFileSync(join(churn.homePath, ".credentials.json"), "utf8"));
    const churnSent: string[] = [];
    const churnSvc = service(r, {
      ...churnKeychain.opts,
      fetchers: {
        claudeRefresh: async (token) => {
          churnSent.push(token);
          churnKeychain.state.raw = churnKeychain.chain(`churn-${churnSent.length}`, r.now() - 1);
          return refused;
        },
      },
    });
    await churnSvc.refreshLimits([churn.id]);
    assert.deepEqual(churnSent, ["churn-0", "churn-1"], "exactly one retry even when the chain keeps moving");
    assert.equal(r.store.getAccount(churn.id)?.status, "auth_needed");
  } finally {
    r.cleanup();
  }
});

test("hon49.4: a rejected Keychain chain is never retried from an older copy: a Keychain item gone, unreadable or failing on the re-read ends the refresh", async () => {
  const r = rig();
  try {
    for (const mode of ["absent", "unreadable", "throws"] as const) {
      const account = seedExpiredClaude(r, `reread-${mode}`, "home-consumed");
      const keychain = sharedKeychain(JSON.stringify({ claudeAiOauth: { accessToken: "kc-access", refreshToken: "kc-live", expiresAt: r.now() - 1 } }));
      const sent: string[] = [];
      const svc = service(r, {
        ...keychain.opts,
        fetchers: {
          claudeRefresh: async (token) => {
            sent.push(token);
            keychain.state.mode = mode;
            return refused;
          },
        },
      });
      await svc.refreshLimits([account.id]);
      assert.deepEqual(sent, ["kc-live"], `re-read ${mode}: the consumed home copy is never sent`);
      assert.equal(r.store.getAccount(account.id)?.status, "auth_needed");
      assert.ok(!r.log.some(line => line.startsWith(`account.refresh.retry account=${account.id}`)));
    }
  } finally {
    r.cleanup();
  }
});

test("hon49.5: without a Keychain, a rejected refresh retries once when the CLI rotated the home file meanwhile", async () => {
  const r = rig();
  try {
    const account = seedExpiredClaude(r, "home-rotated", "home-old");
    const sent: string[] = [];
    const svc = service(r, {
      keychainReader: async () => null,
      keychainStateReader: async () => ({ status: "unavailable" as const }),
      fetchers: {
        claudeRefresh: async (token) => {
          sent.push(token);
          if (token === "home-old") {
            writeFileSync(join(account.homePath, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "x", refreshToken: "home-new", expiresAt: r.now() - 1 } }));
            return refused;
          }
          return granted({ accessToken: "daemon-access", refreshToken: "daemon-refresh", expiresAt: r.now() + HOUR });
        },
        claudeUsage: async () => ({ five_hour: { utilization: 1 }, seven_day: { utilization: 2 } }),
      },
    });
    await svc.refreshLimits([account.id]);
    assert.deepEqual(sent, ["home-old", "home-new"]);
    assert.equal(r.store.getAccount(account.id)?.status, "ok");
  } finally {
    r.cleanup();
  }
});

test("hive2.4: daemon-restart recovery re-attempts every auth_needed Claude account and leaves other harnesses alone", async () => {
  const r = rig();
  try {
    let claudeRefreshes = 0;
    let codexProbes = 0;
    const svc = service(r, {
      fetchers: {
        claudeRefresh: async () => { claudeRefreshes += 1; return granted({ accessToken: "fresh", refreshToken: "rot", expiresAt: r.now() + HOUR }); },
        claudeUsage: async () => ({ five_hour: { utilization: 1 }, seven_day: { utilization: 2 } }),
        codexRateLimits: async () => { codexProbes += 1; return { ok: false, unreadableReason: "auth_failed", error: "nope" }; },
      },
      keychainReader: async () => null,
    });
    const claude = seedExpiredClaude(r, "restarted", "stale-refresh", { status: "auth_needed" });
    const codex = addAccount(r, "codex", "restarted", { status: "auth_needed" });
    const okClaude = addAccount(r, "claude", "healthy-import"); // status ok → not re-attempted
    svc.scheduleRecoveryForAuthNeededClaude();
    await waitFor(() => (r.store.getAccount(claude.id)?.status === "ok" ? true : null), "claude account recovered after restart");
    assert.equal(claudeRefreshes, 1, "the auth_needed claude account was refreshed on restart");
    assert.equal(codexProbes, 0, "restart recovery is scoped to Claude accounts");
    assert.equal(r.store.getAccount(codex.id)?.status, "auth_needed", "the codex account is untouched by claude recovery");
    assert.equal(r.store.getAccount(okClaude.id)?.status, "ok");
    assert.ok(r.log.some((line) => line.includes("account.recover.boot count=1")));
  } finally {
    r.cleanup();
  }
});

test("hive2.5: reauthentication landing DURING recovery is used without a network refresh (check newer credentials first)", async () => {
  const r = rig();
  try {
    let refreshCalls = 0;
    const svc = service(r, {
      fetchers: {
        claudeRefresh: async () => { refreshCalls += 1; return refused; },
        claudeUsage: async (token) => { assert.equal(token, "relogged-access"); return { five_hour: { utilization: 4 }, seven_day: { utilization: 9 } }; },
      },
      keychainReader: async () => null,
    });
    const account = seedExpiredClaude(r, "relogin", "stale-refresh", { status: "auth_needed" });
    // A human re-login lands a FRESH credential on disk before recovery runs.
    writeFileSync(join(account.homePath, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "relogged-access", refreshToken: "relogged-refresh", expiresAt: r.now() + HOUR, subscriptionType: "max" } }));
    const [row] = await svc.refreshLimits([account.id]);
    assert.equal(refreshCalls, 0, "a valid landed credential is used directly — no refresh, no login");
    assert.equal(row?.readable, true);
    assert.equal(r.store.getAccount(account.id)?.status, "ok", "recovery clears auth_needed off the landed credential");
  } finally {
    r.cleanup();
  }
});

test("hive2.6: claudeCredentialFresh preserves a still-valid on-disk token against a delayed error", () => {
  const r = rig();
  try {
    const svc = service(r);
    const fresh = addAccount(r, "claude", "fresh", { vault: { ".credentials.json": JSON.stringify({ claudeAiOauth: { accessToken: "a", expiresAt: r.now() + HOUR } }) } });
    mkdirSync(fresh.homePath, { recursive: true });
    writeFileSync(join(fresh.homePath, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "a", expiresAt: r.now() + HOUR } }));
    assert.equal(svc.claudeCredentialFresh(fresh), true, "an unexpired home token is preserved");

    const expired = seedExpiredClaude(r, "expired", "r");
    assert.equal(svc.claudeCredentialFresh(expired), false, "an expired token is not preservable");

    const absent = addAccount(r, "claude", "absent", { vault: { ".credentials.json": "{}" } });
    assert.equal(svc.claudeCredentialFresh(absent), false, "no oauth block is not preservable");

    const codex = addAccount(r, "codex", "x");
    assert.equal(svc.claudeCredentialFresh(codex), false, "non-claude accounts are never claude-fresh");
  } finally {
    r.cleanup();
  }
});

test("limits.1c: Grok, Kimi, Cursor, MiniMax, and z.ai use their real provider windows; rotating OAuth chains persist", async () => {
  const r = rig();
  try {
    const calls: string[] = [];
    const cursorToken = `${Buffer.from(JSON.stringify({ alg: "RS256" })).toString("base64url")}.${Buffer.from(JSON.stringify({ iss: "https://cursor.test", sub: "auth0|c", exp: Math.floor(r.now() / 1000) + 86_400 })).toString("base64url")}.sig`;
    const svc = service(r, {
      providerHttp: {
        postForm: async (url, _headers, form) => {
          calls.push(`form:${url}`);
          if (url.includes("auth.x.ai")) {
            assert.equal(form.client_id, "grok-client");
            assert.equal(form.refresh_token, "grok-refresh");
            return { access_token: "grok-new", refresh_token: "grok-refresh-new", expires_in: 3600 };
          }
          assert.match(url, /auth\.kimi\.com/);
          assert.equal(form.refresh_token, "kimi-refresh");
          return { access_token: "kimi-new", refresh_token: "kimi-refresh-new", expires_in: 900 };
        },
        getJson: async (url, headers) => {
          calls.push(`get:${url}`);
          if (url.includes("cli-chat-proxy.grok.com")) {
            assert.equal(headers.Authorization, "Bearer grok-new");
            return { config: { creditUsagePercent: 27, currentPeriod: { start: "2026-06-08T00:00:00Z", end: "2026-06-15T00:00:00Z" } } };
          }
          if (url.includes("api.kimi.com")) {
            assert.equal(headers.Authorization, "Bearer kimi-new");
            return {
              user: { membership: { level: "LEVEL_MAX" } },
              usage: { limit: "1000", used: "420", resetTime: "2026-06-15T00:00:00Z" },
              limits: [{ window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" }, detail: { limit: "100", used: "11", resetTime: "2026-06-10T14:00:00Z" } }],
            };
          }
          if (url.includes("minimax.io")) {
            return { model_remains: [{ current_interval_total_count: 100, current_interval_usage_count: 8, end_time: r.now() + HOUR, current_weekly_total_count: 1000, current_weekly_usage_count: 90, weekly_end_time: r.now() + DAY }] };
          }
          assert.match(url, /api\.z\.ai/);
          return { data: { level: "pro", limits: [{ type: "TOKENS_LIMIT", percentage: 14, nextResetTime: r.now() + 2 * HOUR }] } };
        },
        postJson: async (url, headers) => {
          calls.push(`json:${url}`);
          assert.match(url, /api2\.cursor\.sh/);
          assert.equal(headers.Authorization, `Bearer ${cursorToken}`);
          return {
            billingCycleStart: r.now(),
            billingCycleEnd: r.now() + 30 * DAY,
            planUsage: {
              totalSpend: "125",
              limit: "1000",
              totalPercentUsed: 9,
              apiPercentUsed: 44,
            },
          };
        },
      },
    });
    const grok = addAccount(r, "grok", "g", {
      vault: { "auth.json": JSON.stringify({ issuer: { key: "grok-old", refresh_token: "grok-refresh", expires_at: new Date(r.now() - 1).toISOString(), oidc_client_id: "grok-client", sibling: true } }) },
    });
    const kimi = addAccount(r, "kimi", "k", {
      vault: { "credentials/kimi-code.json": JSON.stringify({ access_token: "kimi-old", refresh_token: "kimi-refresh", expires_at: Math.floor(r.now() / 1000) - 1, sibling: true }) },
    });
    const cursor = addAccount(r, "cursor", "c", { vault: { "auth.json": JSON.stringify({ accessToken: cursorToken }) } });
    const minimax = addAccount(r, "opencode", "minimax", { vault: { "xdg-data/opencode/auth.json": JSON.stringify({ "minimax-coding-plan": { type: "api", key: "mini-key" } }) } });
    const zai = addAccount(r, "opencode", "glm", { vault: { "xdg-data/opencode/auth.json": JSON.stringify({ "zai-coding-plan": { type: "api", key: "zai-key" } }) } });

    const rows = new Map((await svc.refreshLimits([grok.id, kimi.id, cursor.id, minimax.id, zai.id])).map((row) => [row.account, row]));
    assert.equal(rows.get(grok.id)?.weeklyPct, 27);
    assert.equal(rows.get(grok.id)?.weeklyMinutes, 10_080);
    assert.equal(rows.get(kimi.id)?.plan, "max");
    assert.equal(rows.get(kimi.id)?.fiveHourPct, 11);
    assert.equal(rows.get(kimi.id)?.weeklyPct, 42);
    assert.equal(rows.get(cursor.id)?.weeklyPct, 44, "routing uses the tighter explicit pool");
    assert.equal(rows.get(cursor.id)?.weeklyMinutes, 43_200);
    assert.deepEqual(rows.get(cursor.id)?.displayWindows, [
      { key: "cursor-models", label: "cursor models", usedPercent: 9, resetsAt: r.now() + 30 * DAY, windowMinutes: 43_200 },
      { key: "other-models", label: "third-party", usedPercent: 44, resetsAt: r.now() + 30 * DAY, windowMinutes: 43_200 },
    ]);
    assert.equal(rows.get(minimax.id)?.fiveHourPct, 8);
    assert.equal(rows.get(minimax.id)?.weeklyPct, 9);
    assert.equal(rows.get(zai.id)?.plan, "pro");
    assert.equal(rows.get(zai.id)?.fiveHourPct, 14);
    assert.equal(calls.length, 7);

    for (const path of [join(grok.homePath, "auth.json"), join(r.vault, "grok", grok.id, "auth.json")]) {
      const entry = (JSON.parse(readFileSync(path, "utf8")) as { issuer: { key: string; refresh_token: string; sibling: boolean } }).issuer;
      assert.equal(entry.key, "grok-new");
      assert.equal(entry.refresh_token, "grok-refresh-new");
      assert.equal(entry.sibling, true);
    }
    for (const path of [join(kimi.homePath, "credentials", "kimi-code.json"), join(r.vault, "kimi", kimi.id, "credentials", "kimi-code.json")]) {
      const credential = JSON.parse(readFileSync(path, "utf8")) as { access_token: string; refresh_token: string; sibling: boolean };
      assert.equal(credential.access_token, "kimi-new");
      assert.equal(credential.refresh_token, "kimi-refresh-new");
      assert.equal(credential.sibling, true);
    }
  } finally {
    r.cleanup();
  }
});

test("limits.1d: the daemon never races a live Grok runtime's rotating refresh token", async () => {
  const r = rig();
  try {
    let refreshCalls = 0;
    const account = addAccount(r, "grok", "live", {
      vault: { "auth.json": JSON.stringify({ issuer: { key: "old", refresh_token: "refresh", expires_at: new Date(r.now() - 1).toISOString(), oidc_client_id: "client" } }) },
    });
    const { bee } = r.store.createBee({ name: "grok-owner", agent: "grok", substrate: "hsr", cwd: "/tmp", account: account.id });
    r.store.updateRuntimeState(bee.id, 1, "running", { pid: 42, pidStartedAt: 1 });
    const svc = service(r, { providerHttp: { postForm: async () => { refreshCalls += 1; return {}; } } });
    const row = (await svc.refreshLimits([account.id]))[0]!;
    assert.equal(refreshCalls, 0);
    assert.equal(row.unreadableReason, "refresh_deferred");
    assert.match(row.error ?? "", /running Grok owns refresh/);
    assert.equal(r.store.getAccount(account.id)?.status, "ok");
  } finally {
    r.cleanup();
  }
});

test("limits.2: freshness policy schedules stale candidates off the caller path, deduplicates the lane, and skips fresh/lone candidates", async () => {
  const r = rig({ accounts: { limitsStaleMs: HOUR } });
  try {
    const fetched: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });
    let gated = true;
    const svc = service(r, {
      fetchers: {
        codexRateLimits: async (home) => {
          fetched.push(home);
          if (gated) await firstGate;
          return { ok: true, limits: { primary: { usedPercent: home.endsWith("-a") ? 50 : 10, windowDurationMins: 300 }, secondary: { usedPercent: home.endsWith("-a") ? 50 : 10, windowDurationMins: 10_080 } } };
        },
      },
    });
    const a = addAccount(r, "codex", "a", { addedAt: 1 });
    // one candidate: no fetch at all
    assert.deepEqual(svc.scheduleFreshLimits("codex").scheduled, []);
    assert.deepEqual(fetched, []);
    const b = addAccount(r, "codex", "b", { addedAt: 2 });
    // Two candidates, no rows: scheduling returns before the gated transport,
    // and a burst joins the same background batch.
    const first = svc.scheduleFreshLimits("codex");
    assert.deepEqual(first.scheduled.sort(), [a.id, b.id]);
    assert.deepEqual(svc.scheduleFreshLimits("codex").scheduled.sort(), [a.id, b.id]);
    await waitFor(() => (fetched.length === 1 ? true : null), "detached Codex refresh started");
    assert.equal(r.store.getAccountLimits(a.id), null, "schedule did not await the provider");
    gated = false;
    releaseFirst();
    await waitFor(() => (fetched.length === 2 && r.store.getAccountLimits(b.id) ? true : null), "background refresh completed");
    assert.equal(fetched.length, 2);
    // 2 minutes later: fresh, nothing refetched; the pick rides the rows
    r.setNow(r.now() + 2 * 60_000);
    assert.deepEqual(svc.scheduleFreshLimits("codex").scheduled, []);
    assert.equal(fetched.length, 2);
    const pick = svc.pick("codex");
    assert.ok(pick.ok);
    assert.equal(pick.account.id, b.id);
    assert.equal(pick.stale, false);
    // 61 minutes later: stale → queued and refreshed in the background.
    r.setNow(r.now() + 61 * 60_000);
    const again = svc.scheduleFreshLimits("codex");
    assert.deepEqual(again.scheduled.sort(), [a.id, b.id]);
    await waitFor(() => (fetched.length === 4 ? true : null), "stale background refresh completed");
    assert.equal(fetched.length, 4);
    // periodic tick: off at 0
    svc.periodicRefreshTick();
    assert.equal(fetched.length, 4);
  } finally {
    r.cleanup();
  }
});

test("limits.3: the periodic in-daemon sweep runs every limitsRefreshMs, never overlaps itself, and is bounded by the fetch timeout", async () => {
  const r = rig({ accounts: { limitsRefreshMs: 1000, limitsFetchTimeoutMs: 50 } });
  try {
    let calls = 0;
    const svc = service(r, {
      fetchers: {
        codexRateLimits: () => {
          calls += 1;
          return new Promise(() => {}); // never answers: the service timeout bounds it
        },
      },
    });
    addAccount(r, "codex", "a");
    svc.periodicRefreshTick();
    svc.periodicRefreshTick(); // joins the in-flight sweep
    await waitFor(() => r.store.getAccountLimits("codex-a") ?? null, "timed-out row", 2000);
    assert.equal(calls, 1);
    assert.match(r.store.getAccountLimits("codex-a")?.error ?? "", /timed out after 50ms/);
    // inside the interval: no new sweep; after it: one more
    svc.periodicRefreshTick();
    assert.equal(calls, 1);
    r.setNow(r.now() + 1001);
    svc.periodicRefreshTick();
    await waitFor(() => (calls === 2 ? true : null), "second sweep", 2000);
  } finally {
    r.cleanup();
  }
});

// ---------------------------------------------------------------------------
// activation
// ---------------------------------------------------------------------------

test("activation.1: an EMPTY home is activated from the vault (+ home defaults, mirrors); a POPULATED home is untouched byte for byte; the vault is never written by a spawn; claude keychain seeded via the injected writer", async () => {
  const r = rig();
  try {
    const written: Array<[string, string]> = [];
    const svc = service(r, { keychainWriter: async (home, creds) => { written.push([home, creds]); return true; } });
    // codex: vault has auth.json + config.toml
    const codex = addAccount(r, "codex", "a", { vault: { "auth.json": '{"tokens":"vault"}', "config.toml": 'model = "custom"\n' } });
    const vaultBefore = recipeFingerprint(join(r.vault, "codex", codex.id), "codex");
    const first = await svc.activateForSpawn(codex, { cwd: "/tmp/w" });
    assert.equal(first.activated, true);
    assert.deepEqual(first.copied, ["auth.json", "config.toml", ".codex/auth.json"]);
    assert.equal(readFileSync(join(codex.homePath, "auth.json"), "utf8"), '{"tokens":"vault"}');
    assert.equal(readFileSync(join(codex.homePath, ".codex", "auth.json"), "utf8"), '{"tokens":"vault"}');
    const toml = readFileSync(join(codex.homePath, "config.toml"), "utf8");
    assert.match(toml, /^model = "custom"$/m, "operator model kept");
    assert.match(toml, /model_reasoning_effort = "xhigh"/);
    assert.match(toml, /service_tier = "fast"/);
    assert.match(toml, /\[notice\]\nhide_full_access_warning = true/);
    // the home is now populated: a live harness rotates its token in the home…
    writeFileSync(join(codex.homePath, "auth.json"), '{"tokens":"rotated-in-home"}');
    writeFileSync(join(codex.homePath, "config.toml"), "model = \"edited\"\n");
    const homeBefore = recipeFingerprint(codex.homePath, "codex");
    // …and the next spawns do NOTHING to it, and never touch the vault
    for (let i = 0; i < 3; i += 1) {
      const again = await svc.activateForSpawn(codex, { cwd: "/tmp/w" });
      assert.equal(again.activated, false);
      assert.equal(again.reason, "home_populated");
    }
    assert.deepEqual(recipeFingerprint(codex.homePath, "codex"), homeBefore, "populated home untouched byte for byte");
    assert.deepEqual(recipeFingerprint(join(r.vault, "codex", codex.id), "codex"), vaultBefore, "no vault write from a spawn");
    // claude: credentials + acceptance + settings defaults + keychain seed
    const claude = addAccount(r, "claude", "b", { vault: { ".credentials.json": JSON.stringify({ claudeAiOauth: { accessToken: "t", expiresAt: 1 } }), ".claude.json": JSON.stringify({ projects: {} }), "settings.json": JSON.stringify({ model: "opus" }) } });
    const act = await svc.activateForSpawn(claude, { cwd: "/tmp/repo" });
    assert.equal(act.activated, true);
    const settings = JSON.parse(readFileSync(join(claude.homePath, "settings.json"), "utf8")) as Record<string, unknown>;
    assert.equal(settings.skipDangerousModePermissionPrompt, true);
    assert.equal(settings.model, "opus", "an explicit model is left alone");
    const cj = JSON.parse(readFileSync(join(claude.homePath, ".claude.json"), "utf8")) as { hasCompletedOnboarding: boolean; bypassPermissionsModeAccepted: boolean; projects: Record<string, { hasTrustDialogAccepted: boolean }> };
    assert.equal(cj.hasCompletedOnboarding, true);
    assert.equal(cj.bypassPermissionsModeAccepted, true);
    assert.equal(cj.projects["/tmp/repo"]?.hasTrustDialogAccepted, true);
    await waitFor(() => (written.length > 0 ? true : null), "keychain writer called");
    assert.equal(written[0]?.[0], claude.homePath);
    assert.match(written[0]?.[1] ?? "", /"accessToken":"t"/);
    // an empty vault + empty home: nothing to activate (a login flow is the way in)
    const bare = r.store.createAccount({ id: "claude-bare", harness: "claude", homePath: join(r.homes, "claude-bare"), label: "bare" });
    assert.equal((await svc.activateForSpawn(bare, { cwd: "/tmp" })).reason, "vault_empty");
    assert.equal(existsSync(join(r.homes, "claude-bare", ".credentials.json")), false);
    // a fresh claude home with no vault settings.json gets the default model
    const fresh = addAccount(r, "claude", "fresh", { vault: { ".credentials.json": "{}" } });
    await svc.activateForSpawn(fresh, { cwd: "/tmp" });
    assert.equal((JSON.parse(readFileSync(join(fresh.homePath, "settings.json"), "utf8")) as { model: string }).model, "opus[1m]");
  } finally {
    r.cleanup();
  }
});

test("activation.2: a populated account waits for the common gateway seeder, preserves operator config, and stores only forwarded names", async () => {
  const r = rig();
  try {
    const account = addAccount(r, "codex", "gateway");
    mkdirSync(account.homePath, { recursive: true });
    writeFileSync(join(account.homePath, "auth.json"), '{"tokens":"operator"}');
    writeFileSync(join(account.homePath, "config.toml"), 'model = "operator-model"\n');
    let release!: () => void;
    const delayed = new Promise<void>((resolve) => { release = resolve; });
    const gateway = {
      name: "apiary",
      protocol: "mcp",
      shim: { command: "/opt/apiary-mcp", args: ["gateway-shim"] },
      env: {},
      envVars: ["APIARY_GATEWAY_URL", "APIARY_SESSION_ID", "APIARY_AGENT_TOKEN"],
      startedAt: "2026-09-07T13:06:00.000Z",
      gatewayRev: 1,
      stateless: true,
    };
    const svc = service(r, {
      gatewayMcpSeeder: async (homePath, harness) => {
        await delayed;
        return seedGatewayMcp(homePath, harness, { gateways: [gateway] });
      },
    });

    let settled = false;
    const activation = svc.activateForSpawn(account, { cwd: "/tmp/work" }).then((result) => {
      settled = true;
      return result;
    });
    await Promise.resolve();
    assert.equal(settled, false, "activation must not report readiness before native MCP reconciliation");
    release();
    assert.equal((await activation).reason, "home_populated");

    const config = readFileSync(join(account.homePath, "config.toml"), "utf8");
    assert.match(config, /^model = "operator-model"$/m);
    assert.match(config, /env_vars = \["APIARY_GATEWAY_URL", "APIARY_SESSION_ID", "APIARY_AGENT_TOKEN", "HIVE_BEE", "HIVE_BEE_ID"\]/);
    assert.doesNotMatch(config, /session-secret|agent-secret/, "gateway secret values are never rendered");
    assert.ok(r.log.some((line) => line.includes("account.activate.gateways") && line.includes("config.toml")));
  } finally {
    r.cleanup();
  }
});

test("activation.3: a Claude home is seeded only with the gateways the launching bee can reach; a legacy apiary shim without its env retires", async () => {
  const r = rig();
  try {
    const account = addAccount(r, "claude", "gateway-launch");
    mkdirSync(account.homePath, { recursive: true });
    writeFileSync(join(account.homePath, ".credentials.json"), '{"claudeAiOauth":{"accessToken":"a","refreshToken":"r","expiresAt":9999999999999}}');
    writeFileSync(join(account.homePath, ".claude.json"), '{"numStartups":1}\n');
    const svc = service(r, {
      gatewayMcpSeeder: undefined,
      gateways: () => [
        { kind: "stdio", name: "apiary", shim: { command: "/opt/node", args: ["/opt/apiaryd.mjs", "gateway-shim"] }, env: {}, envVars: ["APIARY_GATEWAY_URL", "APIARY_SESSION_ID", "APIARY_AGENT_TOKEN"], stateless: true },
        { kind: "stdio", name: "foundation", shim: { command: "/opt/foundation", args: ["mcp"] }, env: {}, stateless: true },
      ],
    });
    const servers = () => Object.keys((JSON.parse(readFileSync(join(account.homePath, ".claude.json"), "utf8")) as { mcpServers?: Record<string, unknown> }).mcpServers ?? {}).sort();

    await svc.activateForSpawn(account, { cwd: "/tmp/work", launchEnv: { APIARY_GATEWAY_URL: "http://gw", APIARY_SESSION_ID: "s", APIARY_AGENT_TOKEN: "t" } });
    assert.deepEqual(servers(), ["apiary", "foundation"]);
    await svc.activateForSpawn(account, { cwd: "/tmp/work", launchEnv: { APIARY_MCP_URL: "http://kernel/mcp" } });
    assert.deepEqual(servers(), ["foundation"], "the shim would exit at once without APIARY_GATEWAY_URL");
  } finally {
    r.cleanup();
  }
});

// ---------------------------------------------------------------------------
// explicit capture (the login FLOW itself is covered in login-flows.test.ts)
// ---------------------------------------------------------------------------

test("capture.1: explicit recovery captures an unchanged valid Claude credential from the external store (dotted account id)", async () => {
  const r = rig();
  const current = JSON.stringify({ claudeAiOauth: { accessToken: "fresh", expiresAt: 999, refreshToken: "r" } });
  try {
    const svc = service(r, { keychainReader: async () => current });
    const account = r.store.createAccount({
      id: "claude-recovery.example",
      harness: "claude",
      homePath: join(r.homes, "claude-recovery.example"),
      label: "recovery.example",
      status: "auth_needed",
    });
    seedVault(r, "claude", account.id, {
      ".credentials.json": JSON.stringify({ claudeAiOauth: { accessToken: "stale", expiresAt: 1 } }),
    });
    const captured = await svc.captureAccount(account);
    assert.equal(captured.source, "external");
    assert.deepEqual(captured.captured, [".credentials.json"]);
    assert.equal(readFileSync(join(r.vault, "claude", account.id, ".credentials.json"), "utf8"), current);
    assert.equal(captured.account.status, "ok");
    assert.equal(captured.account.lastLoginAt, r.now());
    assert.ok(r.log.some((line) => line === `account.capture account=${account.id} source=external files=.credentials.json`));
  } finally {
    r.cleanup();
  }
});

test("capture.2: explicit recovery refuses an invalid current credential without touching the vault or login state", async () => {
  const r = rig();
  try {
    const svc = service(r);
    const account = r.store.createAccount({ id: "codex-recovery-invalid", harness: "codex", homePath: join(r.homes, "codex-recovery-invalid"), label: "invalid", status: "auth_needed" });
    mkdirSync(account.homePath, { recursive: true });
    writeFileSync(join(account.homePath, "auth.json"), "not-json");

    await assert.rejects(() => svc.captureAccount(account), /no valid codex credential found/);
    assert.equal(existsSync(join(r.vault, "codex", account.id, "auth.json")), false);
    assert.equal(r.store.getAccount(account.id)?.status, "auth_needed");
    assert.equal(r.store.getAccount(account.id)?.lastLoginAt, null);
  } finally {
    r.cleanup();
  }
});

// ---------------------------------------------------------------------------
// importer + backfill
// ---------------------------------------------------------------------------

function fixtureRoot(dir: string): string {
  const root = join(dir, "old-hive");
  mkdirSync(join(root, "vault", "claude", "claude-tormod-thto.no"), { recursive: true });
  mkdirSync(join(root, "vault", "codex", "codex-tormod-thto.no"), { recursive: true });
  mkdirSync(join(root, "vault", "grok", "grok-x"), { recursive: true });
  mkdirSync(join(root, "homes", "claude-tormod-thto.no"), { recursive: true });
  mkdirSync(join(root, "homes", "codex-tormod-thto.no"), { recursive: true });
  writeFileSync(join(root, "vault", "claude", "claude-tormod-thto.no", ".credentials.json"), "{}");
  writeFileSync(join(root, "vault", "codex", "codex-tormod-thto.no", "auth.json"), "{}");
  writeFileSync(join(root, "homes", "codex-tormod-thto.no", "auth.json"), "{}");
  writeFileSync(
    join(root, "vault", "accounts.json"),
    JSON.stringify([
      { id: "claude-tormod-thto.no", tool: "claude", label: "tormod@thto.no", email: "tormod@thto.no", addedAt: "2026-06-10T07:21:45.119Z", provider: "anthropic", autoPickPenalty: 25 },
      { id: "codex-tormod-thto.no", tool: "codex", label: "tormod@thto.no", addedAt: "2026-06-10T07:21:45.123Z", provider: "openai", pausedAt: "2026-07-01T00:00:00Z" },
      { id: "grok-x", tool: "grok", label: "x", addedAt: "2026-06-16T10:29:20.174Z" },
      { id: "kimi-default", tool: "kimi", label: "default", addedAt: "2026-06-16T10:29:20.802Z" },
      { tool: "broken" },
    ]),
  );
  return root;
}

test("import.1: the old registry → rows (dry-run plans, real applies, re-run skips); the operator's ids/penalty/pause/addedAt come across; env-only bees backfill by home path", () => {
  const r = rig();
  try {
    const svc = service(r);
    const root = fixtureRoot(r.dir);
    const dry = svc.importRegistry(root, { dryRun: true });
    assert.equal(dry.applied, false);
    assert.equal(dry.counts.import, 4);
    assert.equal(dry.counts.skip, 1);
    assert.deepEqual(dry.byHarness, { claude: { import: 1, skip: 0 }, codex: { import: 1, skip: 0 }, grok: { import: 1, skip: 0 }, kimi: { import: 1, skip: 0 } });
    assert.equal(r.store.listAccounts().length, 0, "dry-run writes nothing");
    const claudeEntry = dry.entries.find((e) => e.id === "claude-tormod-thto.no")!;
    assert.equal(claudeEntry.vaultHasCredentials, true);
    assert.equal(claudeEntry.homeExists, true);
    assert.equal(claudeEntry.homeHasCredentials, false);
    assert.equal(claudeEntry.penalty, 25);
    assert.equal(claudeEntry.homePath, join(root, "homes", "claude-tormod-thto.no"));
    const codexEntry = dry.entries.find((e) => e.id === "codex-tormod-thto.no")!;
    assert.equal(codexEntry.status, "paused");
    assert.equal(codexEntry.homeHasCredentials, true);
    // an env-only imported bee whose home is the codex account's home
    const { bee } = r.store.createBee({ name: "old", agent: "codex", substrate: "hsr", cwd: "/tmp", env: { CODEX_HOME: join(root, "homes", "codex-tormod-thto.no") }, importedFrom: "frozen" });
    const { bee: other } = r.store.createBee({ name: "elsewhere", agent: "codex", substrate: "hsr", cwd: "/tmp", env: { CODEX_HOME: "/nowhere" } });
    const real = svc.importRegistry(root);
    assert.equal(real.applied, true);
    assert.equal(real.counts.import, 4);
    const claude = r.store.getAccount("claude-tormod-thto.no")!;
    assert.equal(claude.penalty, 25);
    assert.equal(claude.addedAt, Date.parse("2026-06-10T07:21:45.119Z"));
    assert.equal(claude.label, "tormod@thto.no");
    assert.equal(r.store.getAccount("codex-tormod-thto.no")?.status, "paused");
    assert.equal(r.store.getAccount("kimi-default")?.harness, "kimi");
    const again = svc.importRegistry(root);
    assert.equal(again.counts.import, 0);
    assert.equal(again.counts.skip, 5);
    assert.ok(again.entries.every((e) => e.action === "skip"));
    // backfill
    const plan = svc.backfillBeeAccounts({ dryRun: true });
    assert.deepEqual(plan.bound.map((b) => [b.beeId, b.account]), [[bee.id, "codex-tormod-thto.no"]]);
    assert.deepEqual(plan.unmatched.map((u) => u.beeId), [other.id]);
    assert.equal(r.store.getBee(bee.id)?.account, null);
    svc.backfillBeeAccounts();
    assert.equal(r.store.getBee(bee.id)?.account, "codex-tormod-thto.no");
    assert.deepEqual(svc.backfillBeeAccounts().bound, [], "idempotent");
    // refusals
    assert.match(svc.importRegistry(join(r.dir, "nope"), { dryRun: true }).refusal ?? "", /no old registry/);
  } finally {
    r.cleanup();
  }
});

const realHive = join(homedir(), ".hive");
const realRegistry = join(realHive, "vault", "accounts.json");

test("import.2 (READ-ONLY): a dry-run of the importer against the REAL ~/.hive plans the operator's accounts without writing anything", { skip: !existsSync(realRegistry) && "no ~/.hive/vault/accounts.json on this machine" }, () => {
  const r = rig();
  try {
    const svc = service(r);
    const before = statSync(realRegistry).mtimeMs;
    const report = svc.importRegistry(realHive, { dryRun: true });
    assert.equal(report.applied, false);
    assert.equal(report.refusal, undefined);
    assert.ok(report.counts.import >= 1);
    assert.equal(statSync(realRegistry).mtimeMs, before, "the old registry was not touched");
    assert.equal(r.store.listAccounts().length, 0, "dry-run wrote no rows");
    // Print the census for the report (stderr, so `--test-reporter` output stays clean).
    process.stderr.write(`\n[import.2] REAL ~/.hive dry-run: ${JSON.stringify({ counts: report.counts, byHarness: report.byHarness, entries: report.entries.map((e) => ({ id: e.id, vault: e.vaultHasCredentials, home: e.homeExists, homeCreds: e.homeHasCredentials, status: e.status, penalty: e.penalty })) })}\n`);
  } finally {
    r.cleanup();
  }
});

// ---------------------------------------------------------------------------
// credential health (F2): validation evidence, never file-existence
// ---------------------------------------------------------------------------

test("health.1: credentialHealthOf — absent without a primary credential; a file alone is unverified; login or a readable limits probe verify", () => {
  const r = rig();
  try {
    const svc = service(r);

    // No vault, no home: absent.
    const bare = r.store.createAccount({ id: "codex-bare", harness: "codex", homePath: join(r.homes, "codex-bare"), label: "bare" });
    assert.equal(svc.credentialHealthOf(bare), "absent");

    // A credential FILE (vault or home) with zero validation evidence: unverified.
    const filed = addAccount(r, "codex", "filed");
    assert.equal(svc.credentialHealthOf(filed), "unverified");

    // A recorded login (login flow / explicit capture) is validation evidence.
    const login = r.store.recordAccountLogin(filed.id).account;
    assert.equal(svc.credentialHealthOf(login), "verified");

    // A readable limits probe is validation evidence too (probe == auth check).
    const probed = addAccount(r, "codex", "probed");
    assert.equal(svc.credentialHealthOf(probed), "unverified");
    limitsRow(r, probed.id, 10, 5, r.now() + 3 * HOUR);
    assert.equal(svc.credentialHealthOf(probed), "verified");

    // An UNREADABLE limits row proves nothing: still unverified.
    const failed = addAccount(r, "codex", "failed");
    r.store.putAccountLimits(failed.id, { readable: false, unreadableReason: "auth_failed", error: "401" });
    assert.equal(svc.credentialHealthOf(failed), "unverified");
  } finally {
    r.cleanup();
  }
});

// ---------------------------------------------------------------------------
// v18 — honest credentials: import from the machine's vendor home, status
// that never claims ok without a credential, the real probe as verification
// ---------------------------------------------------------------------------

const CODEX_AUTH = '{"auth_mode":"chatgpt","OPENAI_API_KEY":null,"tokens":{"id_token":"i","access_token":"a","refresh_token":"r","account_id":"acc"},"last_refresh":"2026-04-01T00:00:00Z"}';

function fakeMachine(r: Rig): { home: string; env: Record<string, string | undefined> } {
  const home = join(r.dir, "machine-home");
  mkdirSync(home, { recursive: true });
  return { home, env: {} };
}

function writeAt(path: string, content: string): void {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, content);
}

test("import.v18.1: importExisting copies the vendor home's credential (+ config) into the vault — the home env var when set, else the recipe default under $HOME; nothing anywhere is a typed refusal listing every path checked", async () => {
  const r = rig();
  try {
    const svc = service(r, { keychainReader: async () => null, cursorAuthReader: async () => null });
    const machine = fakeMachine(r);
    const target = { harness: "codex", id: "codex-w", homePath: join(r.homes, "codex-w") };

    // Nothing anywhere: refusal, and the caller sees exactly what was checked (account home, vault, vendor home).
    const nothing = await svc.importExistingCredentials(target, { env: machine.env, home: machine.home });
    assert.equal(nothing.ok, false);
    assert.deepEqual(nothing.checked, [
      { path: join(target.homePath, "auth.json"), state: "missing" },
      { path: join(r.vault, "codex", "codex-w", "auth.json"), state: "missing" },
      { path: join(machine.home, ".codex", "auth.json"), state: "missing" },
    ]);
    assert.equal(existsSync(join(r.vault, "codex", "codex-w")), false, "a refusal writes nothing");

    // The field finding: ~/.codex/auth.json (real shape, stale April session) with CODEX_HOME unset.
    writeAt(join(machine.home, ".codex", "auth.json"), CODEX_AUTH);
    writeAt(join(machine.home, ".codex", "config.toml"), 'model = "gpt-5.6"\n');
    const imported = await svc.importExistingCredentials(target, { env: machine.env, home: machine.home });
    assert.ok(imported.ok);
    assert.equal(imported.source, "vendor_home");
    assert.equal(imported.from, join(machine.home, ".codex"));
    assert.deepEqual(imported.files, ["auth.json", "config.toml"]);
    assert.equal(readFileSync(join(r.vault, "codex", "codex-w", "auth.json"), "utf8"), CODEX_AUTH);
    assert.equal(readFileSync(join(r.vault, "codex", "codex-w", "config.toml"), "utf8"), 'model = "gpt-5.6"\n');
    assert.equal(existsSync(target.homePath), false, "the account home is never written by an import (activation does that at spawn)");
    // The row it seeds: a credential exists but nothing validated it → unverified; status ok is honest (contrary evidence flips it).
    const row = r.store.createAccount({ ...target, label: "w", status: svc.honestStatus(target, "ok") });
    assert.equal(row.status, "ok");
    assert.equal(svc.credentialHealthOf(row), "unverified");
    assert.equal(row.lastLoginAt, null, "an import is not a login");

    // A leftover vault entry is found FIRST on a second import for the same id (no vendor read needed).
    const again = await svc.importExistingCredentials(target, { env: {}, home: join(r.dir, "nowhere") });
    assert.ok(again.ok);
    assert.equal(again.source, "vault");

    // The home env var wins over the default dir; a blank value is unset.
    const envHome = join(r.dir, "codex-env-home");
    writeAt(join(envHome, "auth.json"), '{"tokens":{"access_token":"env"}}');
    const viaEnv = await svc.importExistingCredentials({ harness: "codex", id: "codex-e", homePath: join(r.homes, "codex-e") }, { env: { CODEX_HOME: envHome }, home: machine.home });
    assert.ok(viaEnv.ok);
    assert.equal(viaEnv.source, "vendor_home");
    assert.equal(viaEnv.from, envHome);
    assert.deepEqual(viaEnv.files, ["auth.json"]);
    assert.equal(readFileSync(join(r.vault, "codex", "codex-e", "auth.json"), "utf8"), '{"tokens":{"access_token":"env"}}');

    // An unparsable primary is `invalid`, never adopted.
    const badHome = join(r.dir, "codex-bad");
    writeAt(join(badHome, "auth.json"), "not json");
    const bad = await svc.importExistingCredentials({ harness: "codex", id: "codex-bad", homePath: join(r.homes, "codex-bad") }, { env: { CODEX_HOME: badHome }, home: machine.home });
    assert.equal(bad.ok, false);
    assert.deepEqual(bad.checked.at(-1), { path: join(badHome, "auth.json"), state: "invalid" });

    // The account's own home (a machine home handed in as homePath) is adopted first and captured into the vault.
    const handedIn = join(r.dir, "handed-in");
    writeAt(join(handedIn, "auth.json"), '{"tokens":{"access_token":"home"}}');
    const fromHome = await svc.importExistingCredentials({ harness: "codex", id: "codex-h", homePath: handedIn }, { env: {}, home: machine.home });
    assert.ok(fromHome.ok);
    assert.equal(fromHome.source, "home");
    assert.deepEqual(fromHome.files, ["auth.json"]);
    assert.equal(readFileSync(join(r.vault, "codex", "codex-h", "auth.json"), "utf8"), '{"tokens":{"access_token":"home"}}');

    // No recipe: nothing to import (the home is the account).
    const stub = await svc.importExistingCredentials({ harness: "stub", id: "stub-x", homePath: join(r.homes, "stub-x") }, { env: {}, home: machine.home });
    assert.equal(stub.ok, false);
    assert.deepEqual(stub.checked, []);
  } finally {
    r.cleanup();
  }
});

test("import.v18.2: relocated vendor files — Claude's ~/.claude.json + Keychain item (external), opencode's XDG data store — land under the recipe's vault layout", async () => {
  const r = rig();
  try {
    const machine = fakeMachine(r);
    const keychainReads: string[] = [];
    const claudeCred = JSON.stringify({ claudeAiOauth: { accessToken: "kc", refreshToken: "rk", expiresAt: r.now() + HOUR } });
    const svc = service(r, {
      keychainReader: async (home) => {
        keychainReads.push(home);
        return home === join(machine.home, ".claude") ? claudeCred : null;
      },
      cursorAuthReader: async () => null,
    });
    // macOS shape: no .credentials.json file; ~/.claude.json at $HOME; settings under ~/.claude.
    writeAt(join(machine.home, ".claude.json"), '{"projects":{}}');
    writeAt(join(machine.home, ".claude", "settings.json"), '{"model":"opus"}');
    const claude = await svc.importExistingCredentials({ harness: "claude", id: "claude-m", homePath: join(r.homes, "claude-m") }, { env: {}, home: machine.home });
    assert.ok(claude.ok);
    assert.equal(claude.source, "external");
    assert.equal(claude.from, `keychain:${join(machine.home, ".claude")}`);
    assert.deepEqual(claude.files, [".credentials.json", ".claude.json", "settings.json"]);
    assert.deepEqual(keychainReads, [join(machine.home, ".claude")]);
    assert.equal(readFileSync(join(r.vault, "claude", "claude-m", ".credentials.json"), "utf8"), claudeCred);
    assert.equal(readFileSync(join(r.vault, "claude", "claude-m", ".claude.json"), "utf8"), '{"projects":{}}');
    assert.deepEqual(claude.checked.map((c) => c.state), ["missing", "missing", "missing", "present"]);
    // A Keychain item that is not a credential document is `invalid`, and the import refuses.
    const svc2 = service(r, { keychainReader: async () => '{"nope":true}', cursorAuthReader: async () => null });
    const refused = await svc2.importExistingCredentials({ harness: "claude", id: "claude-n", homePath: join(r.homes, "claude-n") }, { env: {}, home: machine.home });
    assert.equal(refused.ok, false);
    assert.equal(refused.checked.at(-1)?.state, "invalid");
    // opencode: XDG_DATA_HOME relocates the auth store; the vault keeps the account-home layout.
    const xdg = join(r.dir, "xdg-data");
    writeAt(join(xdg, "opencode", "auth.json"), '{"anthropic":{"type":"api","key":"k"}}');
    const oc = await svc.importExistingCredentials({ harness: "opencode", id: "opencode-o", homePath: join(r.homes, "opencode-o") }, { env: { XDG_DATA_HOME: xdg }, home: machine.home });
    assert.ok(oc.ok);
    assert.equal(oc.source, "vendor_home");
    assert.deepEqual(oc.files, ["xdg-data/opencode/auth.json"]);
    assert.equal(readFileSync(join(r.vault, "opencode", "opencode-o", "xdg-data", "opencode", "auth.json"), "utf8"), '{"anthropic":{"type":"api","key":"k"}}');
  } finally {
    r.cleanup();
  }
});

test("status.v18: honestStatus never returns ok without a credential (auth_needed instead); paused / auth_needed pass through; a recipe-less harness is always credentialed", () => {
  const r = rig();
  try {
    const svc = service(r);
    const bare = { harness: "codex", id: "codex-bare", homePath: join(r.homes, "codex-bare") };
    assert.equal(svc.honestStatus(bare, "ok"), "auth_needed");
    assert.equal(svc.honestStatus(bare, "paused"), "paused");
    assert.equal(svc.honestStatus(bare, "auth_needed"), "auth_needed");
    const filed = addAccount(r, "codex", "filed");
    assert.equal(svc.honestStatus(filed, "ok"), "ok");
    assert.equal(svc.honestStatus({ harness: "stub", id: "stub-s", homePath: join(r.homes, "stub-s") }, "ok"), "ok");
    // the pair every consumer relies on: status ok ⇒ health is never absent
    const ok = r.store.createAccount({ ...bare, label: "bare", status: svc.honestStatus(bare, "ok") });
    assert.equal(ok.status, "auth_needed");
    assert.equal(svc.credentialHealthOf(ok), "absent");
    assert.equal(svc.mirrorRow(ok).credentialHealth, "absent");
    // login success (capture / flow) flips it to ok + verified
    mkdirSync(ok.homePath, { recursive: true });
    writeFileSync(join(ok.homePath, "auth.json"), '{"tokens":{"access_token":"t"}}');
    const login = r.store.recordAccountLogin(ok.id).account;
    assert.equal(login.status, "ok");
    assert.equal(svc.mirrorRow(login).credentialHealth, "verified");
  } finally {
    r.cleanup();
  }
});

test("verify.v18: the real limits probe settles an import — readable → verified (and the row is re-published for the mirror), auth failure → auth_needed; no probe → unverified; nothing → absent; a Codex probe activates the EMPTY home from the vault first", async () => {
  const r = rig();
  try {
    let answer: "ok" | "auth" = "ok";
    const probed: string[] = [];
    const svc = service(r, {
      fetchers: {
        codexRateLimits: async (home) => {
          probed.push(home);
          if (answer === "auth") return { ok: false, unreadableReason: "auth_failed", error: "401 Unauthorized" };
          return { ok: true, limits: { primary: { usedPercent: 3, windowDurationMins: 300 }, secondary: { usedPercent: 9, windowDurationMins: 10_080 } } };
        },
      },
      keychainReader: async () => null,
    });
    // imported (vault only, empty home), status ok, unverified
    const imported = addAccount(r, "codex", "imp", { vault: { "auth.json": CODEX_AUTH } });
    assert.equal(svc.credentialHealthOf(imported), "unverified");
    const seqBefore = r.store.lastAuditSeq();
    const ok = await svc.verifyCredentials(imported);
    assert.equal(ok.outcome, "verified");
    assert.equal(ok.probe, "limits");
    assert.equal(ok.limits?.readable, true);
    assert.equal(ok.account.status, "ok");
    assert.equal(svc.credentialHealthOf(ok.account), "verified");
    assert.deepEqual(probed, [imported.homePath], "the probe ran against the account home");
    assert.equal(readFileSync(join(imported.homePath, "auth.json"), "utf8"), CODEX_AUTH, "the empty home was activated from the vault so codex app-server could see the credential");
    assert.ok(r.log.some((l) => l.startsWith(`account.activate account=${imported.id}`) && l.endsWith("by=limits_probe")));
    // the mirror learns: a status-neutral verification still re-publishes the account row
    const puts = r.store.auditRows(seqBefore).filter((row) => row.kind === "account.put");
    assert.equal(puts.length, 1);
    assert.equal(puts[0]?.payload.reason, "credential health unverified → verified by limits probe");
    assert.ok(r.log.includes(`account.credential_health account=${imported.id} unverified→verified by=limits_probe`));
    // a second, identical probe changes nothing and re-publishes nothing
    const seqMid = r.store.lastAuditSeq();
    assert.equal((await svc.verifyCredentials(ok.account)).outcome, "verified");
    assert.equal(r.store.auditRows(seqMid).filter((row) => row.kind === "account.put").length, 0);

    // a stale session: the provider refuses → auth_needed with the typed reason on the limits row
    answer = "auth";
    const stale = addAccount(r, "codex", "stale", { vault: { "auth.json": CODEX_AUTH } });
    const bad = await svc.verifyCredentials(stale);
    assert.equal(bad.outcome, "auth_needed");
    assert.equal(bad.account.status, "auth_needed");
    assert.equal(bad.limits?.unreadableReason, "auth_failed");
    assert.equal(svc.credentialHealthOf(bad.account), "unverified", "a failed probe is no validation evidence");

    // no probe for the harness: honest `unverified`, probe none
    const stub = r.store.createAccount({ id: "stub-s", harness: "stub", homePath: join(r.homes, "stub-s"), label: "s" });
    assert.deepEqual(await svc.verifyCredentials(stub), { account: stub, outcome: "unverified", probe: "none", limits: null });
    assert.equal(svc.hasCredentialProbe("stub"), false);
    // nothing to verify
    const bare = r.store.createAccount({ id: "codex-bare", harness: "codex", homePath: join(r.homes, "codex-bare"), label: "bare" });
    const absent = await svc.verifyCredentials(bare);
    assert.equal(absent.outcome, "absent");
    assert.equal(absent.account.status, "auth_needed");
    assert.equal(r.store.getAccount(bare.id)?.status, "auth_needed");

    // background scheduling: only probe-capable accounts are queued; the outcome lands on the row
    answer = "ok";
    const later = addAccount(r, "codex", "later", { vault: { "auth.json": CODEX_AUTH } });
    assert.deepEqual(svc.scheduleVerification([later.id, stub.id, "nope"]), [later.id]);
    await waitFor(() => (svc.credentialHealthOf(r.store.getAccount(later.id)!) === "verified" ? true : null), "background verification landed");
    // a populated home is left alone by the probe's activation rule
    const populated = addAccount(r, "codex", "pop", { vault: { "auth.json": CODEX_AUTH } });
    mkdirSync(populated.homePath, { recursive: true });
    writeFileSync(join(populated.homePath, "auth.json"), '{"tokens":{"access_token":"home-owned"}}');
    await svc.verifyCredentials(populated);
    assert.equal(readFileSync(join(populated.homePath, "auth.json"), "utf8"), '{"tokens":{"access_token":"home-owned"}}');
    assert.equal(activateHomeIfEmpty("codex", populated.homePath, join(r.vault, "codex", populated.id)).reason, "home_populated");
  } finally {
    r.cleanup();
  }
});

test("import.v18.3: the old-registry importer creates a credential-less record as auth_needed, never as a usable-looking ok row", () => {
  const r = rig();
  try {
    const svc = service(r);
    const root = join(r.dir, "old-hive");
    mkdirSync(join(root, "vault", "codex", "codex-creds"), { recursive: true });
    writeFileSync(join(root, "vault", "codex", "codex-creds", "auth.json"), CODEX_AUTH);
    writeFileSync(join(root, "vault", "accounts.json"), JSON.stringify([
      { id: "codex-creds", tool: "codex", label: "creds", addedAt: "2026-06-10T07:21:45.119Z" },
      { id: "codex-empty", tool: "codex", label: "empty", addedAt: "2026-06-10T07:21:45.119Z" },
      { id: "codex-parked", tool: "codex", label: "parked", addedAt: "2026-06-10T07:21:45.119Z", pausedAt: "2026-06-11T00:00:00Z" },
    ]));
    const report = svc.importRegistry(root);
    assert.deepEqual(report.entries.map((e) => [e.id, e.status]), [["codex-creds", "ok"], ["codex-empty", "auth_needed"], ["codex-parked", "paused"]]);
    assert.equal(r.store.getAccount("codex-empty")?.status, "auth_needed");
    assert.equal(r.store.getAccount("codex-creds")?.status, "ok");
    assert.equal(svc.credentialHealthOf(r.store.getAccount("codex-empty")!), "absent");
  } finally {
    r.cleanup();
  }
});


test("Grok central busy limits probes preserve account auth during ownership changes", async () => {
  const r = rig();
  try {
    const account = addAccount(r, "grok", "busy-proof");
    const svc = service(r);
    svc.grokCredentials.ensure = async () => { throw new CredentialAuthorityError("credential ownership is changing", "operation_in_progress"); };
    for (const phase of ["enrolling", "disabling", "refreshing"] as const) {
      r.store.putAccountCredentialAuthority({ account: account.id, phase, generation: 1, expiresAt: r.now() + HOUR, operationKey: "busy-proof" });
      const [row] = await svc.refreshLimits([account.id]);
      assert.equal(row?.unreadableReason, "provider_error");
      assert.equal(r.store.getAccount(account.id)?.status, "ok");
    }
    console.log("Grok busy probes: enrolling/disabling/refreshing operation_in_progress=provider_error; account auth remains ok");
  } finally { r.cleanup(); }
});

test("lease unknown stays raw across reopen, refuses readiness and admission, and names the account", async () => {
  for (const raw of ["{", "{}", '{"shareId":7}', '{"shareId":"s","authorityNodeId":"n","epoch":1,"expiresAt":null,"adoptedAt":null,"endedAt":[]}']) {
    const r = rig({ accounts: { allocationMode: "active" } });
    try {
      const account = addAccount(r, "claude", "unknown");
      limitsRow(r, account.id, 1, 1, r.now() + DAY);
      r.store.close();
      const seed = new DatabaseSync(join(r.dir, "core.sqlite3"));
      seed.prepare("UPDATE accounts SET source='leased', leased_from=? WHERE id=?").run(raw, account.id);
      seed.close();
      for (let reopen = 0; reopen < 2; reopen++) {
        r.store = openCoreStore(join(r.dir, "core.sqlite3"), { now: r.now, ephemeral: true });
        const svc = service(r);
        const row = r.store.getAccount(account.id)!;
        assert.deepEqual(row.leasedFrom, { kind: "unknown" });
        assert.deepEqual(r.store.listAccounts()[0]!.leasedFrom, { kind: "unknown" });
        assert.deepEqual(svc.credentialReadiness(row), { ready: false, code: "account_unavailable", reason: "lease_unknown", message: `account ${account.id}: lease record unreadable; re-lease or repair before it can take work` });
        assert.equal(svc.readiness(row).ready, false);
        assert.equal(svc.credentialHealthOf(row), "unverified");
        assert.equal(svc.admitNewWork("claude", { operation: "spawn", requestKey: "unknown-lease", context: null }).ok, false);
        assert.equal(svc.pick("claude").ok, false);
        const held = (error: unknown) => error instanceof Error && "code" in error && error.code === "account_unavailable" && "reason" in error && error.reason === "lease_unknown" && error.message === "lease record unreadable; re-lease or repair before it can take work";
        const vaultBefore = readFileSync(join(r.vault, "claude", row.id, ".credentials.json"), "utf8");
        const homeBefore = existsSync(row.homePath);
        const login = new LoginFlowService({ store: r.store, cfg: r.cfg, accounts: svc, log: () => undefined });
        await assert.rejects(() => login.start(row), held);
        await login.shutdown();
        assert.throws(() => svc.assertLocalAccount(row), held);
        await assert.rejects(() => svc.captureAccount(row), held);
        assert.throws(() => r.store.createAccount({ id: row.id, harness: row.harness, label: row.label, homePath: row.homePath }), held);
        assert.throws(() => r.store.setAccountStatus(row.id, "ok", "should not repair"), held);
        assert.equal(r.store.activeLoginFlow(row.id), null);
        assert.equal(existsSync(row.homePath), homeBefore);
        assert.equal(readFileSync(join(r.vault, "claude", row.id, ".credentials.json"), "utf8"), vaultBefore);
        const presented = svc.mirrorRow(row);
        assert.equal(presented.source, "leased");
        assert.equal(presented.leasedFrom, null);
        assert.equal(presented.status, "paused");
        assert.equal(presented.pausedBy, "lease");
        assert.equal(presented.pausedOwner, null);
        assert.equal(presented.statusReason, "lease record unreadable; re-lease or repair before it can take work");
        assert.throws(() => svc.installLease({ id: row.id, harness: row.harness, label: row.label, shareId: "replacement", authorityNodeId: "other-node", epoch: 2, files: [], expiresAt: null }), error => error instanceof Error && "code" in error && error.code === "account_lease_conflict" && error.message === presented.statusReason);
        assert.equal(r.store.listAccounts().length, 1);
        const text = accountLine(presented, undefined, false);
        assert.ok(text.includes(account.id));
        assert.ok(text.includes("lease record unreadable; re-lease or repair before it can take work"));
        r.store.close();
        const inspect = new DatabaseSync(join(r.dir, "core.sqlite3"), { readOnly: true });
        try { assert.equal(inspect.prepare("SELECT leased_from FROM accounts WHERE id=?").get(account.id)?.leased_from, raw); }
        finally { inspect.close(); }
      }
    } finally { r.cleanup(); }
  }
});

test("lease unknown background refresh cannot activate a home or probe credentials", async () => {
  for (const harness of ["claude", "codex"]) for (const source of ["local", "leased"]) {
    const r = rig({ accounts: { limitsRefreshMs: 1 } });
    try {
      const account = addAccount(r, harness, "background");
      r.store.close();
      const seed = new DatabaseSync(join(r.dir, "core.sqlite3"));
      seed.prepare("UPDATE accounts SET source=?, leased_from=? WHERE id=?").run(source, "{}", account.id);
      seed.close();
      r.store = openCoreStore(join(r.dir, "core.sqlite3"), { now: r.now, ephemeral: true });
      let probes = 0;
      const svc = service(r, { fetchers: {
        claudeUsage: async () => { probes++; throw new Error("unexpected probe"); },
        codexRateLimits: async () => { probes++; throw new Error("unexpected probe"); },
      } });
      const row = r.store.getAccount(account.id)!;
      const out = await svc.refreshLimits();
      assert.equal(out[0]?.readable, false);
      assert.equal(out[0]?.error, "lease record unreadable; re-lease or repair before it can take work");
      svc.periodicRefreshTick(); svc.centralEarlyRefreshTick(); svc.centralRefreshRetryTick();
      await assert.rejects(() => svc.activateForSpawn(row, { cwd: r.dir }), /lease record unreadable/);
      await assert.rejects(() => svc.verifyCredentials(row), /lease record unreadable/);
      assert.equal(probes, 0);
      assert.equal(existsSync(row.homePath), false);
      assert.equal(r.store.getAccount(row.id)?.source, source);
      const presented = svc.mirrorRow(row);
      assert.equal(presented.source, "leased");
      assert.equal(presented.status, "paused");
      assert.equal(presented.pausedBy, "lease");
      r.store.close();
      const inspect = new DatabaseSync(join(r.dir, "core.sqlite3"), { readOnly: true });
      try { assert.equal(inspect.prepare("SELECT leased_from FROM accounts").get()?.leased_from, "{}"); }
      finally { inspect.close(); }
    } finally { r.cleanup(); }
  }
});

test("agy.email: parseAgyOauthEmail reads a clean id_token_email and refuses anything else", () => {
  const doc = (email: unknown) => JSON.stringify({ token: { access_token: "a", token_type: "Bearer", refresh_token: "r", expiry: "2026-12-07T00:00:00Z", expires_in: 3599 }, auth_method: "consumer", id_token_email: email });
  assert.equal(parseAgyOauthEmail(doc("tormod.haugland@gmail.com")), "tormod.haugland@gmail.com");
  assert.equal(parseAgyOauthEmail(doc("  person@example.com \t")), "person@example.com");
  assert.equal(parseAgyOauthEmail(JSON.stringify({ token: { access_token: "a" } })), null);
  assert.equal(parseAgyOauthEmail(doc("")), null);
  assert.equal(parseAgyOauthEmail(doc("   ")), null);
  assert.equal(parseAgyOauthEmail(doc(42)), null);
  assert.equal(parseAgyOauthEmail(doc(null)), null);
  assert.equal(parseAgyOauthEmail(doc("a@b.c\nlabel")), null);
  assert.equal(parseAgyOauthEmail(doc("a@b.c\rx")), null);
  assert.equal(parseAgyOauthEmail(doc("a\u0000@b.c")), null);
  assert.equal(parseAgyOauthEmail(doc("a\u007f@b.c")), null);
  assert.equal(parseAgyOauthEmail(doc(`${"a".repeat(195)}@b.co`)), `${"a".repeat(195)}@b.co`);
  assert.equal(parseAgyOauthEmail(doc(`${"a".repeat(196)}@b.co`)), null);
  assert.equal(parseAgyOauthEmail("{not json"), null);
  assert.equal(parseAgyOauthEmail("[]"), null);
  assert.equal(parseAgyOauthEmail(null), null);
});

test("agy.relabel: a placeholder agy account that completes an OAuth capture takes its id_token_email as label; chosen labels, missing emails and non-OAuth methods stay put", () => {
  const r = rig();
  try {
    const svc = service(r);
    const oauthMarker = '{"method":"oauth-personal"}';
    const token = (email?: string) => JSON.stringify({ token: { access_token: "agy-access-SENTINEL", token_type: "Bearer", refresh_token: "agy-refresh-SENTINEL", expiry: new Date(r.now() + 3_600_000).toISOString(), expires_in: 3599 }, auth_method: "consumer", ...(email === undefined ? {} : { id_token_email: email }) });

    // placeholder + OAuth + email → relabeled, id/home unchanged, account.put carries the label
    const fresh = addAccount(r, "agy", "x", { vault: {} });
    const placeholder = r.store.updateAccountFields(fresh.id, { label: "new-8hcvrm" }).account;
    agyHome(placeholder, { [AGY_AUTH]: oauthMarker, [AGY_TOKEN]: token(" tormod.haugland@gmail.com ") });
    const seq = r.store.lastAuditSeq();
    const captured = svc.persistCredentialCapture(placeholder, AGY_AUTH, oauthMarker, {});
    assert.equal(captured.ok, true);
    assert.ok(captured.ok);
    assert.equal(captured.account.label, "tormod.haugland@gmail.com");
    assert.equal(captured.account.id, placeholder.id);
    assert.equal(captured.account.homePath, placeholder.homePath);
    assert.equal(r.store.getAccount(placeholder.id)?.label, "tormod.haugland@gmail.com");
    const puts = r.store.auditRows(seq).filter((row) => row.kind === "account.put" && (row.payload.account as { id: string }).id === placeholder.id);
    assert.equal((puts.at(-1)?.payload.account as { label: string }).label, "tormod.haugland@gmail.com");
    assert.ok(r.log.includes(`account.login.relabeled account=${placeholder.id}`));
    assert.doesNotMatch(r.log.join("\n"), /SENTINEL|gmail/);
    assert.equal(readFileSync(join(r.vault, "agy", placeholder.id, AGY_TOKEN), "utf8"), token(" tormod.haugland@gmail.com "), "credentials are captured untouched");

    // a chosen label is never replaced
    const personal = addAccount(r, "agy", "personal", { vault: {} });
    agyHome(personal, { [AGY_AUTH]: oauthMarker, [AGY_TOKEN]: token("someone@example.com") });
    const kept = svc.persistCredentialCapture(personal, AGY_AUTH, oauthMarker, {});
    assert.ok(kept.ok);
    assert.equal(kept.account.label, "personal");

    // placeholder without id_token_email: capture succeeds, label stays
    const noEmail = r.store.updateAccountFields(addAccount(r, "agy", "y", { vault: {} }).id, { label: "new-abc123" }).account;
    agyHome(noEmail, { [AGY_AUTH]: oauthMarker, [AGY_TOKEN]: token() });
    const quiet = svc.persistCredentialCapture(noEmail, AGY_AUTH, oauthMarker, {});
    assert.ok(quiet.ok);
    assert.equal(quiet.account.label, "new-abc123");
    const bad = r.store.updateAccountFields(addAccount(r, "agy", "z", { vault: {} }).id, { label: "new-bad1" }).account;
    agyHome(bad, { [AGY_AUTH]: oauthMarker, [AGY_TOKEN]: token("a@b.c\nnew line") });
    const refused = svc.persistCredentialCapture(bad, AGY_AUTH, oauthMarker, {});
    assert.ok(refused.ok);
    assert.equal(refused.account.label, "new-bad1");

    // API-key and Agent Platform sign-ins never relabel from a leftover OAuth token
    for (const [suffix, doc] of [["k", { method: "gemini-api-key", apiKey: "AIza-SENTINEL" }], ["v", { method: "agent-platform", project: "my-proj-1", location: "global" }]] as const) {
      const acct = r.store.updateAccountFields(addAccount(r, "agy", suffix, { vault: {} }).id, { label: `new-${suffix}1` }).account;
      const raw = JSON.stringify(doc);
      agyHome(acct, { [AGY_AUTH]: raw, [AGY_TOKEN]: token("leftover@example.com"), [AGY_ADC]: "{}" });
      const result = svc.persistCredentialCapture(acct, AGY_AUTH, raw, {});
      assert.ok(result.ok, `${doc.method} capture succeeds`);
      assert.equal(result.account.label, `new-${suffix}1`, `${doc.method} keeps its placeholder`);
    }
  } finally {
    r.cleanup();
  }
});

function fakeIdToken(claims: unknown): string {
  return ["eyJhbGciOiJub25lIn0", Buffer.from(JSON.stringify(claims)).toString("base64url"), "SENTINEL-SIG"].join(".");
}

function codexAuth(idToken: unknown): string {
  return JSON.stringify({ OPENAI_API_KEY: null, tokens: { id_token: idToken, access_token: "codex-access-SENTINEL", refresh_token: "codex-refresh-SENTINEL", account_id: "acct-SENTINEL" }, last_refresh: "2026-12-01T00:00:00Z" });
}

test("account.email: only a clean email from Codex's id_token, Claude Code's .claude.json or Claude's token/profile response is taken", () => {
  assert.equal(accountLabelEmail("  person@example.com "), "person@example.com");
  for (const bad of ["", "   ", "no-at-sign", "a@b.c\nx", "a\u0000@b.c", `${"a".repeat(196)}@b.co`, 42, null, undefined, { email: "a@b.c" }]) assert.equal(accountLabelEmail(bad), null, JSON.stringify(bad));
  assert.equal(accountLabelEmail(`${"a".repeat(195)}@b.co`), `${"a".repeat(195)}@b.co`);

  assert.equal(codexAuthEmail(codexAuth(fakeIdToken({ email: "coder@example.com", sub: "user-SENTINEL" }))), "coder@example.com");
  assert.equal(codexAuthEmail(codexAuth(fakeIdToken({ "https://api.openai.com/profile": { email: " nested@example.com " } }))), "nested@example.com");
  assert.equal(codexAuthEmail(codexAuth(fakeIdToken({ email: "top@example.com", "https://api.openai.com/profile": { email: "nested@example.com" } }))), "top@example.com");
  assert.equal(codexAuthEmail(codexAuth(fakeIdToken({ email: "not-an-email", "https://api.openai.com/profile": { email: "nested@example.com" } }))), "nested@example.com");
  assert.equal(codexAuthEmail(codexAuth(fakeIdToken({ sub: "user-SENTINEL" }))), null);
  assert.equal(codexAuthEmail(codexAuth(fakeIdToken(["a@b.c"]))), null);
  assert.equal(codexAuthEmail(codexAuth("not.a-jwt")), null);
  assert.equal(codexAuthEmail(codexAuth("a.%%%.c")), null);
  assert.equal(codexAuthEmail(codexAuth("only-one-part")), null);
  assert.equal(codexAuthEmail(codexAuth(42)), null);
  assert.equal(codexAuthEmail(JSON.stringify({ OPENAI_API_KEY: "sk-SENTINEL" })), null);
  assert.equal(codexAuthEmail("{not json"), null);
  assert.equal(codexAuthEmail(null), null);

  assert.equal(claudeHomeEmail(JSON.stringify({ oauthAccount: { accountUuid: "u", emailAddress: "claude@example.com" } })), "claude@example.com");
  assert.equal(claudeHomeEmail(JSON.stringify({ oauthAccount: { accountUuid: "u" } })), null);
  assert.equal(claudeHomeEmail(JSON.stringify({ oauthAccount: { emailAddress: "bad\nlabel@example.com" } })), null);
  assert.equal(claudeHomeEmail(JSON.stringify({ hasCompletedOnboarding: true })), null);
  assert.equal(claudeHomeEmail("[]"), null);
  assert.equal(claudeHomeEmail(null), null);

  assert.deepEqual(claudeIdentityOf({ account: { uuid: "acct", email_address: "token@example.com" }, organization: { uuid: "org" } }), { accountUuid: "acct", organizationUuid: "org", email: "token@example.com" });
  assert.deepEqual(claudeIdentityOf({ account: { uuid: "acct", email: "profile@example.com" } }), { accountUuid: "acct", organizationUuid: null, email: "profile@example.com" });
  assert.deepEqual(claudeIdentityOf({ account: { uuid: "acct", email_address: "no-at" } }), { accountUuid: "acct", organizationUuid: null });
  assert.equal(claudeIdentityOf({ account: { email_address: "orphan@example.com" } }), null);
});

test("account.relabel: placeholder Codex and Claude accounts take the signed-in email on capture; chosen labels and missing or malformed emails stay put", () => {
  const r = rig();
  try {
    const svc = service(r);
    const placeholder = (harness: string, suffix: string, label: string) => r.store.updateAccountFields(addAccount(r, harness, suffix, { vault: {} }).id, { label }).account;

    const codex = placeholder("codex", "a", "new-8hcvrm");
    const raw = codexAuth(fakeIdToken({ email: " coder@example.com ", sub: "user-SENTINEL", "https://api.openai.com/auth": { chatgpt_account_id: "acct-SENTINEL" } }));
    agyHome(codex, { "auth.json": raw });
    const seq = r.store.lastAuditSeq();
    const captured = svc.persistCredentialCapture(codex, "auth.json", raw, {});
    assert.ok(captured.ok);
    assert.equal(captured.account.label, "coder@example.com");
    assert.equal(captured.account.id, codex.id);
    assert.equal(captured.account.homePath, codex.homePath);
    assert.equal(r.store.getAccount(codex.id)?.label, "coder@example.com");
    const puts = r.store.auditRows(seq).filter((row) => row.kind === "account.put" && (row.payload.account as { id: string }).id === codex.id);
    assert.equal((puts.at(-1)?.payload.account as { label: string }).label, "coder@example.com");
    assert.ok(r.log.includes(`account.login.relabeled account=${codex.id}`));
    assert.equal(readFileSync(join(r.vault, "codex", codex.id, "auth.json"), "utf8"), raw, "credentials are captured untouched");

    const nested = placeholder("codex", "b", "new-b1");
    const nestedRaw = codexAuth(fakeIdToken({ "https://api.openai.com/profile": { email: "nested@example.com", email_verified: true } }));
    agyHome(nested, { "auth.json": nestedRaw });
    const nestedCaptured = svc.persistCredentialCapture(nested, "auth.json", nestedRaw, {});
    assert.ok(nestedCaptured.ok);
    assert.equal(nestedCaptured.account.label, "nested@example.com");

    const chosen = addAccount(r, "codex", "work", { vault: {} });
    agyHome(chosen, { "auth.json": raw });
    const kept = svc.persistCredentialCapture(chosen, "auth.json", raw, {});
    assert.ok(kept.ok);
    assert.equal(kept.account.label, "work");

    for (const [suffix, idToken] of [["c", fakeIdToken({ sub: "user-SENTINEL" })], ["d", fakeIdToken({ email: "no-at-sign" })], ["e", "garbage"]] as const) {
      const acct = placeholder("codex", suffix, `new-${suffix}1`);
      const bytes = codexAuth(idToken);
      agyHome(acct, { "auth.json": bytes });
      const result = svc.persistCredentialCapture(acct, "auth.json", bytes, {});
      assert.ok(result.ok);
      assert.equal(result.account.label, `new-${suffix}1`);
    }
    const apiKey = placeholder("codex", "k", "new-k1");
    const keyRaw = JSON.stringify({ OPENAI_API_KEY: "sk-SENTINEL" });
    agyHome(apiKey, { "auth.json": keyRaw });
    const keyed = svc.persistCredentialCapture(apiKey, "auth.json", keyRaw, {});
    assert.ok(keyed.ok);
    assert.equal(keyed.account.label, "new-k1");

    const credentials = JSON.stringify({ claudeAiOauth: { accessToken: "claude-access-SENTINEL", refreshToken: "claude-refresh-SENTINEL", expiresAt: r.now() + HOUR, scopes: ["user:inference"] } });
    const claude = placeholder("claude", "a", "new-c1aude");
    agyHome(claude, { ".credentials.json": credentials, ".claude.json": JSON.stringify({ oauthAccount: { accountUuid: "acct-SENTINEL", emailAddress: "claude@example.com" } }) });
    const claudeCaptured = svc.persistCredentialCapture(claude, ".credentials.json", credentials, { ".credentials.json": credentials });
    assert.ok(claudeCaptured.ok);
    assert.equal(claudeCaptured.account.label, "claude@example.com");
    assert.ok(r.log.includes(`account.login.relabeled account=${claude.id}`));

    const given = placeholder("claude", "b", "new-b2");
    agyHome(given, { ".credentials.json": credentials, ".claude.json": JSON.stringify({ oauthAccount: { emailAddress: "home@example.com" } }) });
    const preferred = svc.persistCredentialCapture(given, ".credentials.json", credentials, { ".credentials.json": credentials }, { email: "grant@example.com" });
    assert.ok(preferred.ok);
    assert.equal(preferred.account.label, "grant@example.com");

    const fallback = placeholder("claude", "c", "new-c3");
    agyHome(fallback, { ".credentials.json": credentials, ".claude.json": JSON.stringify({ oauthAccount: { emailAddress: "home@example.com" } }) });
    const fellBack = svc.persistCredentialCapture(fallback, ".credentials.json", credentials, { ".credentials.json": credentials }, { email: "not an email" });
    assert.ok(fellBack.ok);
    assert.equal(fellBack.account.label, "home@example.com");

    const bare = placeholder("claude", "d", "new-d4");
    agyHome(bare, { ".credentials.json": credentials });
    const quiet = svc.persistCredentialCapture(bare, ".credentials.json", credentials, { ".credentials.json": credentials });
    assert.ok(quiet.ok);
    assert.equal(quiet.account.label, "new-d4");

    const leaks = [JSON.stringify(r.store.auditRows()), r.log.join("\n")].join("\n");
    assert.doesNotMatch(leaks, /SENTINEL/);
    assert.deepEqual(r.log.filter((line) => line.startsWith("account.login.relabeled")), [codex.id, nested.id, claude.id, given.id, fallback.id].map((id) => `account.login.relabeled account=${id}`));
  } finally {
    r.cleanup();
  }
});

test("accounts.rebind-after-await: bee.import binds the account it picked only if the same incarnation still has live lease material", () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-rebind-"));
  try {
    const store = openCoreStore(join(dir, "core.sqlite3"), { ephemeral: true });
    const picked = store.createAccount({ id: "codex-picked", harness: "codex", homePath: join(dir, "home"), label: "picked" });
    assert.equal(accountRebindRefusal(picked, store.getAccount(picked.id)), null, "unchanged: bind");
    store.setAccountLease(picked.id, { shareId: "share-picked", authorityNodeId: "authority", epoch: 1, expiresAt: 2_000_000_000, revokedAt: null, adoptedAt: null });
    assert.equal(accountRebindRefusal(picked, store.getAccount(picked.id)), null, "a live lease: bind");
    store.revokeAccountLease(picked.id);
    assert.equal(accountRebindRefusal(picked, store.getAccount(picked.id)), "account_lease_revoked", "revoked during the await");
    store.removeAccount(picked.id);
    assert.equal(accountRebindRefusal(picked, store.getAccount(picked.id)), "account_not_found", "removed during the await");
    const again = store.createAccount({ id: "codex-picked", harness: "codex", homePath: join(dir, "home"), label: "picked", addedAt: picked.addedAt + 1 });
    assert.equal(accountRebindRefusal(picked, again), "account_not_found", "a new incarnation under the same id is not the picked account");
    store.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("AccountHolds: an import in progress references its account until released, counted per bee", () => {
  const holds = new AccountHolds();
  holds.assertFree("codex-a");
  const first = holds.hold("codex-a", "bee-2");
  const second = holds.hold("codex-a", "bee-1");
  const again = holds.hold("codex-a", "bee-1");
  const referenced = (beeIds: string[]) => (error: unknown) => error instanceof RpcError && error.code === "account_referenced"
    && JSON.stringify(error.details) === JSON.stringify({ beeIds, claimIds: [] });
  assert.throws(() => holds.assertFree("codex-a"), referenced(["bee-1", "bee-2"]));
  holds.assertFree("codex-b");
  first();
  first();
  second();
  assert.throws(() => holds.assertFree("codex-a"), referenced(["bee-1"]), "a second hold by the same bee still counts");
  again();
  holds.assertFree("codex-a");
});
