/**
 * Warm Cell pool safety invariants (spawn-floor work, 2026-09-21).
 *
 * Covers the contract the daemon relies on: a claim serves only a clean,
 * reachable member; provisioning replay/idempotency survives a claim; a stale
 * or dirty member is never handed out; concurrent spawns cannot double-claim.
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createHash } from "node:crypto";
import {
  buildPoolMember,
  claimFromPool,
  listPoolMembers,
  poolMemberCount,
  poolTargetSha,
  reapPool,
  repoKeyFor,
} from "../src/warmPool.ts";
import { reserveCell, provisionCell, type ProvisionRequest } from "../src/provision.ts";
import { isProvisioned, readLedger } from "../src/ledger.ts";
import { cellPaths } from "../src/layout.ts";
import { g, makeOrigin, commitOn } from "./helpers.ts";

const OPTS = { disableCow: true, useGitImages: false } as const;
const BUILD = { racyIndexWindowMs: 0 } as const;

function setup() {
  const root = mkdtempSync(join(tmpdir(), "warmpool-"));
  const cellsRoot = join(root, "cells");
  const origin = makeOrigin(root);
  return { root, cellsRoot, origin, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function reserve(cellsRoot: string, origin: { repo: string; sha: string }, beeId: string, sha?: string): ProvisionRequest {
  const req: ProvisionRequest = {
    beeId,
    originRepo: origin.repo,
    sha: sha ?? origin.sha,
    wrapper: `wrap-${beeId}`,
    repoName: "origin",
    cellId: createHash("sha256").update(beeId).digest("hex").slice(0, 12),
  };
  reserveCell(cellsRoot, { ...req });
  return req;
}

test("claim serves an exact-sha member and reaps it", () => {
  const { cellsRoot, origin, cleanup } = setup();
  try {
    const member = buildPoolMember(cellsRoot, { originRepo: origin.repo, repoName: "origin", sha: origin.sha }, OPTS, BUILD);
    assert.ok(member);
    assert.equal(poolMemberCount(cellsRoot, repoKeyFor(origin.repo, "origin")), 1);
    assert.deepEqual(readdirSync(join(cellsRoot, "_warmpool", repoKeyFor(origin.repo, "origin"))), [member]);

    const req = reserve(cellsRoot, origin, "bee-exact");
    const claimed = claimFromPool(cellsRoot, req);
    assert.ok(claimed, "expected a claim");
    assert.equal(claimed!.sha, origin.sha);
    // The bee's own cell now has a checkout at the wanted sha.
    const paths = cellPaths(cellsRoot, req.wrapper, req.repoName, req.cellId);
    assert.equal(g(paths.spaceDir, ["rev-parse", "HEAD"]), origin.sha);
    assert.equal(g(paths.spaceDir, ["status", "--porcelain"]), "");
    const ledger = readLedger(paths.ledgerPath);
    assert.ok(ledger && isProvisioned(ledger), "bee ledger must be provisioned after a claim");
    assert.equal(ledger!.beeId, "bee-exact");
    // Member consumed.
    assert.equal(poolMemberCount(cellsRoot, repoKeyFor(origin.repo, "origin")), 0);
  } finally {
    cleanup();
  }
});

test("provisionCell replays (no re-clone) after a claim — idempotency survives the pool", () => {
  const { cellsRoot, origin, cleanup } = setup();
  try {
    buildPoolMember(cellsRoot, { originRepo: origin.repo, repoName: "origin", sha: origin.sha }, OPTS, BUILD);
    const req = reserve(cellsRoot, origin, "bee-replay");
    const claimed = claimFromPool(cellsRoot, req);
    assert.ok(claimed);
    // The daemon's start() still runs provisionCell against the (now provisioned)
    // ledger; it must short-circuit rather than clone over the claimed tree.
    const result = provisionCell(cellsRoot, req, `start-bee-replay-g1`, OPTS);
    assert.equal(result.replayed, true);
    const paths = cellPaths(cellsRoot, req.wrapper, req.repoName, req.cellId);
    assert.equal(g(paths.spaceDir, ["rev-parse", "HEAD"]), origin.sha);
  } finally {
    cleanup();
  }
});

test("claim applies a checkout delta to a reachable older sha", () => {
  const { cellsRoot, origin, cleanup } = setup();
  try {
    const sha1 = origin.sha;
    const sha2 = commitOn(origin.repo, "src/added.ts", "export const two = 2;\n", "second");
    // Build the member at HEAD (sha2); it contains sha1 as an ancestor.
    buildPoolMember(cellsRoot, { originRepo: origin.repo, repoName: "origin", sha: sha2 }, OPTS, BUILD);
    const req = reserve(cellsRoot, origin, "bee-delta", sha1);
    const claimed = claimFromPool(cellsRoot, req);
    assert.ok(claimed, "member holding sha2 should serve sha1 via a delta");
    const paths = cellPaths(cellsRoot, req.wrapper, req.repoName, req.cellId);
    assert.equal(g(paths.spaceDir, ["rev-parse", "HEAD"]), sha1);
    assert.equal(g(paths.spaceDir, ["status", "--porcelain"]), "");
    assert.ok(!existsSync(join(paths.spaceDir, "src", "added.ts")), "delta must remove the sha2-only file");
  } finally {
    cleanup();
  }
});

test("a member behind the origin fetches the wanted commit and serves it", () => {
  const { cellsRoot, origin, cleanup } = setup();
  try {
    buildPoolMember(cellsRoot, { originRepo: origin.repo, repoName: "origin", sha: origin.sha }, OPTS, BUILD);
    const sha2 = commitOn(origin.repo, "src/added.ts", "export const two = 2;\n", "second");
    const req = reserve(cellsRoot, origin, "bee-behind", sha2);
    const claimed = claimFromPool(cellsRoot, req);
    assert.ok(claimed, "a member behind the origin should catch up by fetch");
    const paths = cellPaths(cellsRoot, req.wrapper, req.repoName, req.cellId);
    assert.equal(g(paths.spaceDir, ["rev-parse", "HEAD"]), sha2);
    assert.equal(g(paths.spaceDir, ["status", "--porcelain"]), "");
    assert.ok(existsSync(join(paths.spaceDir, "src", "added.ts")));
  } finally {
    cleanup();
  }
});

test("a sha the origin lacks is not served, and the member is kept", () => {
  const { cellsRoot, origin, cleanup } = setup();
  try {
    buildPoolMember(cellsRoot, { originRepo: origin.repo, repoName: "origin", sha: origin.sha }, OPTS, BUILD);
    const req = reserve(cellsRoot, origin, "bee-unknown", "0".repeat(40));
    assert.equal(claimFromPool(cellsRoot, req), null, "an unreachable sha must not be served from the pool");
    assert.equal(poolMemberCount(cellsRoot, repoKeyFor(origin.repo, "origin")), 1, "the member stays usable");
  } finally {
    cleanup();
  }
});

test("a dirty member is never handed out", () => {
  const { cellsRoot, origin, cleanup } = setup();
  try {
    const member = buildPoolMember(cellsRoot, { originRepo: origin.repo, repoName: "origin", sha: origin.sha }, OPTS, BUILD);
    // Dirty the member's working tree.
    const members = listPoolMembers(cellsRoot, repoKeyFor(origin.repo, "origin"));
    assert.equal(members.length, 1);
    writeFileSync(join(members[0]!.paths.spaceDir, "DIRTY.txt"), "uncommitted\n");
    const req = reserve(cellsRoot, origin, "bee-dirty");
    const claimed = claimFromPool(cellsRoot, req);
    assert.equal(claimed, null, "a dirty member must not be claimed");
    assert.equal(poolMemberCount(cellsRoot, repoKeyFor(origin.repo, "origin")), 0, "dirty member discarded");
    // The bee's cell was not populated by the failed claim.
    const paths = cellPaths(cellsRoot, req.wrapper, req.repoName, req.cellId);
    assert.ok(!existsSync(paths.spaceDir), "bee space must stay empty for the cold fallback");
    void member;
  } finally {
    cleanup();
  }
});

test("two concurrent claims cannot take the same member", () => {
  const { cellsRoot, origin, cleanup } = setup();
  try {
    buildPoolMember(cellsRoot, { originRepo: origin.repo, repoName: "origin", sha: origin.sha }, OPTS, BUILD);
    const reqA = reserve(cellsRoot, origin, "bee-a");
    const reqB = reserve(cellsRoot, origin, "bee-b");
    const a = claimFromPool(cellsRoot, reqA);
    const b = claimFromPool(cellsRoot, reqB);
    const hits = [a, b].filter(Boolean).length;
    assert.equal(hits, 1, "exactly one of two claims may win the single member");
  } finally {
    cleanup();
  }
});

test("buildPoolMember honours maxSize", () => {
  const { cellsRoot, origin, cleanup } = setup();
  try {
    const req = { originRepo: origin.repo, repoName: "origin", sha: origin.sha };
    assert.ok(buildPoolMember(cellsRoot, req, OPTS, { ...BUILD, maxSize: 1 }));
    assert.equal(buildPoolMember(cellsRoot, req, OPTS, { ...BUILD, maxSize: 1 }), null, "must not exceed maxSize");
    assert.equal(poolMemberCount(cellsRoot, repoKeyFor(origin.repo, "origin")), 1);
  } finally {
    cleanup();
  }
});

test("reapPool drops stale-sha members and keeps current ones", () => {
  const { cellsRoot, origin, cleanup } = setup();
  try {
    const repoKey = repoKeyFor(origin.repo, "origin");
    buildPoolMember(cellsRoot, { originRepo: origin.repo, repoName: "origin", sha: origin.sha }, OPTS, BUILD);
    const sha2 = commitOn(origin.repo, "src/added.ts", "export const two = 2;\n", "second");
    buildPoolMember(cellsRoot, { originRepo: origin.repo, repoName: "origin", sha: sha2 }, OPTS, BUILD);
    assert.equal(poolMemberCount(cellsRoot, repoKey), 2);
    const { reaped } = reapPool(cellsRoot, repoKey, sha2);
    assert.equal(reaped, 1, "the sha1 member is stale");
    assert.equal(poolMemberCount(cellsRoot, repoKey), 1);
    assert.equal(listPoolMembers(cellsRoot, repoKey)[0]!.sha, sha2);
  } finally {
    cleanup();
  }
});

test("reapPool with the origin advances a stale member to the current sha", () => {
  const { cellsRoot, origin, cleanup } = setup();
  try {
    const repoKey = repoKeyFor(origin.repo, "origin");
    buildPoolMember(cellsRoot, { originRepo: origin.repo, repoName: "origin", sha: origin.sha }, OPTS, BUILD);
    const sha2 = commitOn(origin.repo, "src/added.ts", "export const two = 2;\n", "second");
    const refresh = reapPool(cellsRoot, repoKey, sha2, { originRepo: origin.repo, racyIndexWindowMs: 0 });
    assert.deepEqual(refresh, { advanced: 1, reaped: 0 });
    const [member] = listPoolMembers(cellsRoot, repoKey);
    assert.equal(member!.sha, sha2);
    assert.equal(g(member!.paths.spaceDir, ["rev-parse", "HEAD"]), sha2);
    assert.equal(g(member!.paths.spaceDir, ["status", "--porcelain"]), "");
    assert.deepEqual(readdirSync(join(cellsRoot, "_warmpool", repoKey)), [member!.memberId]);

    const req = reserve(cellsRoot, origin, "bee-advanced", sha2);
    const claimed = claimFromPool(cellsRoot, req);
    assert.ok(claimed);
    assert.equal(readLedger(cellPaths(cellsRoot, req.wrapper, req.repoName, req.cellId).ledgerPath)!.sha, sha2);
  } finally {
    cleanup();
  }
});

test("reapPool discards a dirty stale member instead of advancing it", () => {
  const { cellsRoot, origin, cleanup } = setup();
  try {
    const repoKey = repoKeyFor(origin.repo, "origin");
    buildPoolMember(cellsRoot, { originRepo: origin.repo, repoName: "origin", sha: origin.sha }, OPTS, BUILD);
    writeFileSync(join(listPoolMembers(cellsRoot, repoKey)[0]!.paths.spaceDir, "DIRTY.txt"), "uncommitted\n");
    const sha2 = commitOn(origin.repo, "src/added.ts", "export const two = 2;\n", "second");
    assert.deepEqual(reapPool(cellsRoot, repoKey, sha2, { originRepo: origin.repo, racyIndexWindowMs: 0 }), { advanced: 0, reaped: 1 });
    assert.equal(poolMemberCount(cellsRoot, repoKey), 0);
    assert.deepEqual(readdirSync(join(cellsRoot, "_warmpool", repoKey)), []);
  } finally {
    cleanup();
  }
});

test("a member without refs negotiates its fetch from its own HEAD", () => {
  const { root, cellsRoot, origin, cleanup } = setup();
  const trace = join(root, "packet-trace.txt");
  try {
    buildPoolMember(cellsRoot, { originRepo: origin.repo, repoName: "origin", sha: origin.sha }, OPTS, BUILD);
    const [member] = listPoolMembers(cellsRoot, repoKeyFor(origin.repo, "origin"));
    const space = member!.paths.spaceDir;
    for (const ref of g(space, ["for-each-ref", "--format=%(refname)"]).split("\n").filter(Boolean)) g(space, ["update-ref", "-d", ref]);
    const sha2 = commitOn(origin.repo, "src/added.ts", "export const two = 2;\n", "second");
    const req = reserve(cellsRoot, origin, "bee-norefs", sha2);
    process.env.GIT_TRACE_PACKET = trace;
    const claimed = (() => {
      try {
        return claimFromPool(cellsRoot, req);
      } finally {
        delete process.env.GIT_TRACE_PACKET;
      }
    })();
    assert.ok(claimed);
    assert.equal(g(cellPaths(cellsRoot, req.wrapper, req.repoName, req.cellId).spaceDir, ["rev-parse", "HEAD"]), sha2);
    assert.match(readFileSync(trace, "utf8"), new RegExp(`fetch> have ${origin.sha}`), "the fetch must offer the member's HEAD so only the delta is sent");
  } finally {
    cleanup();
  }
});

test("claim returns null (cold fallback) when the pool is empty", () => {
  const { cellsRoot, origin, cleanup } = setup();
  try {
    const req = reserve(cellsRoot, origin, "bee-empty");
    assert.equal(claimFromPool(cellsRoot, req), null);
    const wrapperDir = cellPaths(cellsRoot, req.wrapper, req.repoName, req.cellId).wrapperDir;
    // Only box/ exists (the seed); no space checkout was created.
    assert.deepEqual(readdirSync(wrapperDir), ["box"]);
  } finally {
    cleanup();
  }
});

/** A commit on a side branch the origin's HEAD stays off, like Apiary's integrated tip. */
function commitBeside(repo: string, branch: string, file: string): string {
  g(repo, ["checkout", "-q", "-B", branch]);
  const sha = commitOn(repo, file, `${branch}\n`, `on ${branch}`);
  g(repo, ["checkout", "-q", "main"]);
  return sha;
}

test("poolTargetSha follows a spawn pin with commits the Cell base lacks, and the base otherwise", () => {
  const { origin, cleanup } = setup();
  try {
    assert.equal(poolTargetSha(origin.repo), origin.sha, "no pin: the Cell base");
    assert.equal(poolTargetSha(origin.repo, origin.sha), origin.sha, "an unpinned spawn equals the base");
    const ahead = commitBeside(origin.repo, "integrated", "src/ahead.ts");
    assert.equal(poolTargetSha(origin.repo, ahead), ahead, "a pin ahead of the base wins");
    const base2 = commitOn(origin.repo, "src/base2.ts", "export const b = 2;\n", "base moves on");
    assert.equal(poolTargetSha(origin.repo, ahead), ahead, "a diverged pin still has commits the base lacks");
    assert.equal(poolTargetSha(origin.repo, origin.sha), base2, "an older pin follows the base");
    assert.equal(poolTargetSha(origin.repo, "f".repeat(40)), base2, "a sha the origin lacks follows the base");
  } finally {
    cleanup();
  }
});
