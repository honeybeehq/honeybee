import { closeSync, copyFileSync, existsSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, rmdirSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { revParse, tryGit } from "./git.ts";
import { DEFAULT_LEFTOVER_PATTERNS, leftoverTopLevels } from "./leftovers.ts";
import { landingTargets, type LandingReceipt } from "./landed.ts";
import type { UpstreamRef } from "./upstream.ts";
import { workingTreeStatus, type WorkingTreeStatus } from "./remove.ts";

export const WORK_RECORD_VERSION = 1;
const SHA = /^[0-9a-f]{40}$|^[0-9a-f]{64}$/;
const CELL_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const LARGEST = 5;
const WORK_REF = "refs/hive/work";
const INDEX_REF = "refs/hive/index";
const HEAD_REF = "refs/hive/head";
const STASH_NS = "refs/hive/stash";
const RESTORE_NS = "refs/hive/restore";

export type WorkStage = "measure" | "bundle" | "verify" | "write" | "restore";

export class WorkError extends Error {
  readonly stage: WorkStage;
  readonly reason: string;
  constructor(stage: WorkStage, reason: string, detail?: string) {
    super(`work ${stage}: ${reason}${detail ? `: ${detail}` : ""}`);
    this.name = "WorkError";
    this.stage = stage;
    this.reason = reason;
  }
}

export function cellWorkRootForCells(cellsRoot: string): string {
  return join(dirname(resolve(cellsRoot)), "cell-work");
}

export function workBundlePaths(workRoot: string, cellId: string): { bundle: string; record: string } {
  if (!CELL_ID.test(cellId)) throw new WorkError("write", "invalid_cell_id", cellId);
  return { bundle: join(workRoot, `${cellId}.bundle`), record: join(workRoot, `${cellId}.json`) };
}

export const WORK_REFUSALS = ["no_head", "operation_in_progress", "unmerged_index", "sparse_checkout", "partial_clone", "shallow_clone", "nested_repository"] as const;
export type WorkRefusal = (typeof WORK_REFUSALS)[number];

export interface WorkMeasure {
  commits: number;
  /** Stash entries; each is a commit the bundle carries and the restore stores back in order. */
  stashes: number;
  paths: number;
  modified: number;
  untracked: number;
  capturedBytes: number;
  largest: Array<{ path: string; bytes: number }>;
  refusal: WorkRefusal | null;
  refusalDetail: string | null;
}

export interface WorkBundleRecord {
  version: typeof WORK_RECORD_VERSION;
  cellId: string;
  createdAt: number;
  head: { sha: string; branch: string | null };
  branches: Array<{ name: string; sha: string }>;
  /** `git stash list` newest first: the stash commit and the line the list shows. */
  stashes: Array<{ sha: string; message: string }>;
  work: { sha: string; tree: string } | null;
  index: { sha: string | null; tree: string };
  prerequisites: string[];
  /** The refs the bundle itself carries; a recorded branch missing here is reachable from the origin and recreated from its objects. */
  bundledRefs: string[];
  /** The commits the bundle was cut against (`--not`): the origin's landing targets, or every origin ref when it has none. */
  boundary: string[];
  boundaryKind: "landing" | "all_refs";
  excluded: string[];
  infoExclude: string | null;
  commits: number;
  paths: number;
  capturedBytes: number;
  bundleBytes: number;
  elapsedMs: number;
}

export interface WorkRestoreOutcome {
  status: "restored" | "skipped" | "failed";
  verified: boolean;
  reason: string | null;
  commits: number;
  paths: number;
}

export function workNeeded(measure: Pick<WorkMeasure, "commits" | "paths" | "stashes">): boolean {
  return measure.commits > 0 || measure.paths > 0 || measure.stashes > 0;
}

export function listStashes(repo: string): Array<{ sha: string; message: string }> {
  const res = tryGit(repo, ["stash", "list", "--format=%H%x00%gs"]);
  if (res.status !== 0) return [];
  const out: Array<{ sha: string; message: string }> = [];
  for (const line of res.stdout.split("\n")) {
    const nul = line.indexOf("\0");
    if (nul <= 0) continue;
    const sha = line.slice(0, nul).trim();
    if (SHA.test(sha)) out.push({ sha, message: line.slice(nul + 1) });
  }
  return out;
}

function must(cwd: string, args: string[], stage: WorkStage, opts: { env?: Record<string, string>; input?: string; timeoutMs?: number } = {}): string {
  const res = tryGit(cwd, args, opts);
  if (res.status !== 0) throw new WorkError(stage, "git_failed", `git ${args.join(" ")} exited ${res.status}: ${res.stderr.trim()}`);
  return res.stdout.trim();
}

function gitPath(repo: string, name: string): string | null {
  const res = tryGit(repo, ["rev-parse", "--path-format=absolute", "--git-path", name]);
  return res.status === 0 ? res.stdout.trim() : null;
}

function alternatesValue(dirs: string[]): string {
  return dirs.map((d) => (d.includes(delimiter) || d.startsWith('"') ? `"${d.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"` : d)).join(delimiter);
}

const IN_PROGRESS_MARKERS = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "BISECT_LOG", "rebase-merge", "rebase-apply"] as const;

/** Three git calls: the paths of every marker, the unmerged entries, the config keys a bundle cannot carry. */
export function workRefusal(spaceDir: string): { refusal: WorkRefusal; detail: string | null } | null {
  const names = [...IN_PROGRESS_MARKERS, "info/sparse-checkout", "shallow"];
  const located = tryGit(spaceDir, ["rev-parse", "--path-format=absolute", "--verify", "--quiet", "HEAD^{commit}", ...names.flatMap((n) => ["--git-path", n])]);
  if (located.status !== 0) return { refusal: "no_head", detail: null };
  const paths = located.stdout.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
  if (paths.length !== names.length + 1 || !SHA.test(paths[paths.length - 1] ?? "")) return { refusal: "no_head", detail: null };
  const pathOf = (name: string) => paths[names.indexOf(name)] ?? "";
  for (const marker of IN_PROGRESS_MARKERS) if (existsSync(pathOf(marker))) return { refusal: "operation_in_progress", detail: marker };
  const unmerged = tryGit(spaceDir, ["ls-files", "-u", "-z"]);
  if (unmerged.status !== 0 || unmerged.stdout.length > 0) return { refusal: "unmerged_index", detail: null };
  const config = tryGit(spaceDir, ["config", "--get-regexp", "^(core\\.sparsecheckout|extensions\\.partialclone|remote\\..*\\.promisor)$"]);
  const keys = config.status === 0 ? config.stdout.toLowerCase() : "";
  if (/^core\.sparsecheckout true$/m.test(keys) || existsSync(pathOf("info/sparse-checkout"))) return { refusal: "sparse_checkout", detail: null };
  if (/^extensions\.partialclone /m.test(keys) || /^remote\..*\.promisor true$/m.test(keys)) return { refusal: "partial_clone", detail: null };
  if (existsSync(pathOf("shallow"))) return { refusal: "shallow_clone", detail: null };
  return null;
}

export function nestedRepositories(spaceDir: string, excluded: readonly string[] = []): string[] {
  const res = tryGit(spaceDir, ["ls-files", "--others", "--exclude-standard", "-z", "--", ".", ...excluded.map((top) => `:(exclude,literal)${top}`)]);
  if (res.status !== 0) return [];
  return res.stdout.split("\0").filter((entry) => entry.endsWith("/")).map(stripSlash);
}

function addedGitlinks(spaceDir: string, env: Record<string, string>, headSha: string, stage: WorkStage): string[] {
  const inIndex = must(spaceDir, ["ls-files", "--stage", "-z"], stage, { env }).split("\0").filter((e) => e.startsWith("160000 ")).map((e) => e.slice(e.indexOf("\t") + 1));
  if (inIndex.length === 0) return [];
  const inHead = new Set(must(spaceDir, ["ls-tree", "-r", "-z", headSha], stage).split("\0").filter((e) => e.startsWith("160000 ")).map((e) => e.slice(e.indexOf("\t") + 1)));
  return inIndex.filter((path) => !inHead.has(path));
}

function apparentBytes(path: string): number {
  let st;
  try {
    st = lstatSync(path);
  } catch {
    return 0;
  }
  if (!st.isDirectory()) return st.size;
  let total = 0;
  const stack = [path];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    let entries: string[];
    try {
      entries = readdirSync(current);
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry === ".git") continue;
      const child = join(current, entry);
      let info;
      try {
        info = lstatSync(child);
      } catch {
        continue;
      }
      if (info.isDirectory()) stack.push(child);
      else total += info.size;
    }
  }
  return total;
}

function stripSlash(path: string): string {
  return path.endsWith("/") ? path.slice(0, -1) : path;
}

export interface WorkBoundaryOptions {
  receipts?: readonly LandingReceipt[];
  upstream?: UpstreamRef | null;
  /** Tests: cut against exactly these commits. */
  boundaryShas?: readonly string[];
}

function originObjectDirs(originRepo: string, upstream?: UpstreamRef | null): string[] {
  const objects = existsSync(originRepo) ? gitPath(originRepo, "objects") : null;
  return [...(objects ? [objects] : []), ...(upstream ? [upstream.objectsDir] : [])];
}

/** The origin's (and the upstream mirror's) object store as alternates for a Cell-side git call, so every landing target resolves even when the Cell never fetched it. */
function originAlternates(originRepo: string, upstream?: UpstreamRef | null): Record<string, string> {
  const dirs = originObjectDirs(originRepo, upstream);
  return dirs.length > 0 ? { GIT_ALTERNATE_OBJECT_DIRECTORIES: alternatesValue(dirs) } : {};
}

/**
 * The boundary of what is work: the origin's landing targets (its default
 * branch, the receipts' targets, the upstream mirror). A bundle cut against
 * them has prerequisites only on the default branch's history, which a
 * squash-merged, deleted or force-pushed side branch cannot take away. An
 * origin with no landing target falls back to every one of its refs.
 */
export function workBoundary(spaceDir: string, originRepo: string, opts: WorkBoundaryOptions = {}): { shas: string[]; kind: "landing" | "all_refs" } {
  if (opts.boundaryShas) return { shas: [...opts.boundaryShas], kind: "landing" };
  const targets = new Set<string>();
  if (existsSync(originRepo)) for (const sha of landingTargets(originRepo, opts.receipts ?? [])) targets.add(sha);
  if (opts.upstream) targets.add(opts.upstream.sha);
  if (targets.size === 0) return { shas: originBoundary(spaceDir, originRepo), kind: "all_refs" };
  const check = tryGit(spaceDir, ["cat-file", "--batch-check=%(objectname) %(objecttype)"], { input: [...targets].join("\n") + "\n", env: originAlternates(originRepo, opts.upstream) });
  if (check.status !== 0) return { shas: [], kind: "landing" };
  const present: string[] = [];
  for (const line of check.stdout.split("\n")) {
    const [sha, type] = line.trim().split(" ");
    if (sha && type === "commit") present.push(sha);
  }
  return { shas: present, kind: "landing" };
}

/** Shas of every origin ref (peeled, plus HEAD) that resolve to a commit through the origin's objects. */
export function originBoundary(spaceDir: string, originRepo: string): string[] {
  const listed = tryGit(originRepo, ["for-each-ref", "--format=%(objectname) %(*objectname)"]);
  if (listed.status !== 0) return [];
  const candidates = new Set<string>();
  for (const line of listed.stdout.split("\n")) {
    const [sha, peeled] = line.trim().split(" ");
    const pick = peeled && SHA.test(peeled) ? peeled : sha;
    if (pick && SHA.test(pick)) candidates.add(pick);
  }
  const head = revParse(originRepo, "HEAD");
  if (head) candidates.add(head);
  if (candidates.size === 0) return [];
  const check = tryGit(spaceDir, ["cat-file", "--batch-check=%(objectname) %(objecttype)"], { input: [...candidates].join("\n") + "\n", env: originAlternates(originRepo) });
  if (check.status !== 0) return [];
  const present: string[] = [];
  for (const line of check.stdout.split("\n")) {
    const [sha, type] = line.trim().split(" ");
    if (sha && type === "commit") present.push(sha);
  }
  return present;
}

function countLocalCommits(spaceDir: string, originRepo: string, boundary: string[], upstream?: UpstreamRef | null): number {
  const res = tryGit(spaceDir, ["rev-list", "--count", "--branches", "HEAD", "--stdin"], { input: boundary.map((sha) => `^${sha}\n`).join(""), env: originAlternates(originRepo, upstream) });
  if (res.status !== 0) return 0;
  const n = Number.parseInt(res.stdout.trim(), 10);
  return Number.isFinite(n) ? n : 0;
}

export function measureWork(
  spaceDir: string,
  originRepo: string | null,
  opts: WorkBoundaryOptions & { tree?: WorkingTreeStatus; leftoverPatterns?: readonly string[] } = {},
): WorkMeasure {
  const tree = opts.tree ?? workingTreeStatus(spaceDir, opts.leftoverPatterns ?? DEFAULT_LEFTOVER_PATTERNS);
  const sized: Array<{ path: string; bytes: number }> = [];
  for (const path of tree.modified) sized.push({ path, bytes: apparentBytes(join(spaceDir, path)) });
  for (const path of tree.untracked) sized.push({ path: stripSlash(path), bytes: apparentBytes(join(spaceDir, path)) });
  const capturedBytes = sized.reduce((sum, e) => sum + e.bytes, 0);
  const largest = [...sized].sort((a, b) => b.bytes - a.bytes || (a.path < b.path ? -1 : 1)).slice(0, LARGEST);
  const commits = originRepo && existsSync(originRepo) ? countLocalCommits(spaceDir, originRepo, workBoundary(spaceDir, originRepo, opts).shas, opts.upstream) : 0;
  const stashes = listStashes(spaceDir).length;
  const nested = tree.untracked.length > 0 ? nestedRepositories(spaceDir, leftoverTopLevels(tree.leftovers, opts.leftoverPatterns ?? DEFAULT_LEFTOVER_PATTERNS)) : [];
  const refused = commits > 0 || sized.length > 0 || stashes > 0 ? workRefusal(spaceDir) ?? (nested.length > 0 ? { refusal: "nested_repository" as const, detail: nested[0]! } : null) : null;
  return {
    commits,
    stashes,
    paths: sized.length,
    modified: tree.modified.length,
    untracked: tree.untracked.length,
    capturedBytes,
    largest,
    refusal: refused?.refusal ?? null,
    refusalDetail: refused?.detail ?? null,
  };
}

function seedIndex(spaceDir: string, index: string, env: Record<string, string>, stage: WorkStage): void {
  rmSync(index, { force: true });
  const real = gitPath(spaceDir, "index");
  if (real && existsSync(real)) {
    try {
      copyFileSync(real, index);
      const written = statSync(real);
      utimesSync(index, written.atime, written.mtime);
    } catch {
      rmSync(index, { force: true });
    }
  }
  if (!existsSync(index)) must(spaceDir, ["read-tree", "HEAD"], stage, { env });
}

function localBranches(repo: string): Array<{ name: string; sha: string }> {
  const res = tryGit(repo, ["for-each-ref", "--format=%(refname)%00%(objectname)", "refs/heads/"]);
  if (res.status !== 0) return [];
  const out: Array<{ name: string; sha: string }> = [];
  for (const line of res.stdout.split("\n")) {
    const nul = line.indexOf("\0");
    if (nul <= 0) continue;
    const name = line.slice(0, nul);
    const sha = line.slice(nul + 1).trim();
    if (name.startsWith("refs/heads/") && SHA.test(sha)) out.push({ name: name.slice("refs/heads/".length), sha });
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : 1));
}

function headOf(repo: string): { sha: string; branch: string | null } | null {
  const sha = revParse(repo, "HEAD");
  if (sha == null) return null;
  const symbolic = tryGit(repo, ["symbolic-ref", "--quiet", "HEAD"]);
  const ref = symbolic.status === 0 ? symbolic.stdout.trim() : "";
  return { sha, branch: ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : null };
}

/** The working tree as a tree object, built through a temporary index; the Cell's own index is never written. */
function workingTreeObject(spaceDir: string, index: string, env: Record<string, string>, excluded: readonly string[], stage: WorkStage): string {
  seedIndex(spaceDir, index, env, stage);
  const add = ["add", "-A", "--", ".", ...excluded.map((top) => `:(exclude,literal)${top}`)];
  if (tryGit(spaceDir, add, { env }).status !== 0) {
    rmSync(index, { force: true });
    must(spaceDir, ["read-tree", "HEAD"], stage, { env });
    must(spaceDir, add, stage, { env });
  }
  return must(spaceDir, ["write-tree"], stage, { env });
}

function stagedTreeObject(spaceDir: string, index: string, env: Record<string, string>, stage: WorkStage): string {
  rmSync(index, { force: true });
  const real = gitPath(spaceDir, "index");
  if (real && existsSync(real)) copyFileSync(real, index);
  else must(spaceDir, ["read-tree", "HEAD"], stage, { env });
  return must(spaceDir, ["write-tree"], stage, { env });
}

function bundlePrerequisites(bundle: string): string[] {
  const fd = openSync(bundle, "r");
  try {
    const buf = Buffer.alloc(1024 * 1024);
    let n = 0;
    while (n < buf.length) {
      const got = readSync(fd, buf, n, buf.length - n, n);
      if (got === 0) break;
      n += got;
    }
    const text = buf.subarray(0, n).toString("latin1");
    const out: string[] = [];
    for (const line of text.split("\n")) {
      if (line.length === 0) break;
      if (line.startsWith("-")) {
        const sha = line.slice(1).split(" ")[0] ?? "";
        if (SHA.test(sha)) out.push(sha);
      }
    }
    return out;
  } finally {
    closeSync(fd);
  }
}

function fsyncPath(path: string): void {
  const fd = openSync(path, "r");
  try {
    fsyncSync(fd);
  } catch {
    return;
  } finally {
    closeSync(fd);
  }
}

function writeDurable(path: string, content: string): void {
  const tmp = `${path}.tmp.${process.pid}`;
  writeFileSync(tmp, content);
  fsyncPath(tmp);
  renameSync(tmp, path);
}

export function readWorkRecord(workRoot: string, cellId: string): WorkBundleRecord | null {
  const { record, bundle } = workBundlePaths(workRoot, cellId);
  if (!existsSync(record) || !existsSync(bundle)) return null;
  const parsed = JSON.parse(readFileSync(record, "utf8")) as Partial<WorkBundleRecord>;
  if (parsed.version !== WORK_RECORD_VERSION || parsed.cellId !== cellId || parsed.head == null || !Array.isArray(parsed.branches)) throw new WorkError("restore", "unreadable_record", record);
  return { ...parsed, stashes: Array.isArray(parsed.stashes) ? parsed.stashes : [], bundledRefs: Array.isArray(parsed.bundledRefs) ? parsed.bundledRefs : [], boundary: Array.isArray(parsed.boundary) ? parsed.boundary : [], boundaryKind: parsed.boundaryKind === "landing" ? "landing" : "all_refs" } as WorkBundleRecord;
}

export function dropWorkBundle(workRoot: string, cellId: string): boolean {
  const { record, bundle } = workBundlePaths(workRoot, cellId);
  let dropped = false;
  for (const path of [record, bundle]) {
    if (!existsSync(path)) continue;
    unlinkSync(path);
    dropped = true;
  }
  return dropped;
}

export function listWorkBundles(workRoot: string): Array<{ cellId: string; createdAt: number; bytes: number }> {
  if (!existsSync(workRoot)) return [];
  const out: Array<{ cellId: string; createdAt: number; bytes: number }> = [];
  for (const entry of readdirSync(workRoot)) {
    if (!entry.endsWith(".json")) continue;
    const cellId = entry.slice(0, -".json".length);
    if (!CELL_ID.test(cellId)) continue;
    try {
      const record = readWorkRecord(workRoot, cellId);
      if (record) out.push({ cellId, createdAt: record.createdAt, bytes: record.bundleBytes });
    } catch {
      continue;
    }
  }
  return out.sort((a, b) => a.createdAt - b.createdAt);
}

function bundleHeads(cwd: string, gitDir: string, bundle: string, timeoutMs: number): string[] {
  const res = tryGit(cwd, ["--git-dir", gitDir, "bundle", "list-heads", bundle], { timeoutMs });
  if (res.status !== 0) return [];
  return res.stdout.split("\n").map((l) => l.trim().split(" ")[1] ?? "").filter((r) => r.length > 0).sort();
}

export interface WorkVerifyRef {
  ref: string;
  expected: string;
  got: string | null;
  /** `bundle`: the bundle carries it; `origin`: the origin already reaches it, the restore recreates it from the origin's objects. */
  source: "bundle" | "origin";
  ok: boolean;
}

export interface WorkVerifyReport {
  ok: boolean;
  bundleBytes: number;
  prerequisites: { count: number; missing: string[] };
  refs: WorkVerifyRef[];
  workTree: { expected: string | null; got: string | null; ok: boolean };
  indexTree: { expected: string; got: string | null; ok: boolean };
  connectivity: boolean;
  problems: string[];
}

/**
 * Fetch the bundle into a throwaway bare repository whose only other objects
 * are the origin's (an alternate, read-only) and compare every recorded ref,
 * the working-tree and staged trees, and object connectivity against the
 * record. Nothing in the origin, the bundle or any Cell is written.
 */
export function verifyBundleAgainstOrigin(bundle: string, record: WorkBundleRecord, originObjects: string, verifyGitDir: string, timeoutMs = 10 * 60_000): WorkVerifyReport {
  const problems: string[] = [];
  const cwd = dirname(verifyGitDir);
  const run = (args: string[], input?: string) => tryGit(cwd, ["--git-dir", verifyGitDir, ...args], { input, timeoutMs });
  const must = (args: string[], input?: string) => {
    const res = run(args, input);
    if (res.status !== 0) throw new WorkError("verify", "git_failed", `git ${args.join(" ")} exited ${res.status}: ${res.stderr.trim()}`);
    return res.stdout.trim();
  };
  const report: WorkVerifyReport = {
    ok: false,
    bundleBytes: existsSync(bundle) ? statSync(bundle).size : 0,
    prerequisites: { count: record.prerequisites.length, missing: [] },
    refs: [],
    workTree: { expected: record.work?.tree ?? null, got: null, ok: record.work == null },
    indexTree: { expected: record.index.tree, got: null, ok: false },
    connectivity: false,
    problems,
  };
  try {
    must(["init", "--quiet", "--bare", verifyGitDir]);
    mkdirSync(join(verifyGitDir, "objects", "info"), { recursive: true });
    writeFileSync(join(verifyGitDir, "objects", "info", "alternates"), `${originObjects}\n`);
    for (const sha of record.prerequisites) if (run(["cat-file", "-e", `${sha}^{commit}`]).status !== 0) report.prerequisites.missing.push(sha);
    if (report.prerequisites.missing.length > 0) problems.push(`prerequisites_missing_in_origin: ${report.prerequisites.missing.length} of ${record.prerequisites.length}`);
    const verify = run(["bundle", "verify", "--quiet", bundle]);
    if (verify.status !== 0) problems.push(`bundle_unverifiable: ${verify.stderr.trim()}`);
    const fetched = run(["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", bundle, "+refs/*:refs/*"]);
    if (fetched.status !== 0) problems.push(`fetch_failed: ${fetched.stderr.trim()}`);
    const bundled = new Set(bundleHeads(cwd, verifyGitDir, bundle, timeoutMs));
    if (record.bundledRefs.length > 0 && JSON.stringify([...bundled].sort()) !== JSON.stringify([...record.bundledRefs].sort())) problems.push(`bundled_refs_differ: bundle has ${[...bundled].sort().join(",")}, record says ${[...record.bundledRefs].sort().join(",")}`);
    const check = (ref: string, expected: string) => {
      const res = run(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
      const inBundle = bundled.has(ref);
      const got = inBundle ? (res.status === 0 ? res.stdout.trim() : null) : run(["cat-file", "-e", `${expected}^{commit}`]).status === 0 ? expected : null;
      const ok = got === expected;
      report.refs.push({ ref, expected, got, source: inBundle ? "bundle" : "origin", ok });
      if (!ok) problems.push(`ref_mismatch: ${ref} is ${got ?? "absent"}, expected ${expected}`);
    };
    for (const b of record.branches) check(`refs/heads/${b.name}`, b.sha);
    for (const [index, s] of record.stashes.entries()) check(`${STASH_NS}/${index}`, s.sha);
    check(HEAD_REF, record.head.sha);
    if (record.work) {
      check(WORK_REF, record.work.sha);
      const tree = run(["rev-parse", "--verify", "--quiet", `${WORK_REF}^{tree}`]);
      report.workTree.got = tree.status === 0 ? tree.stdout.trim() : null;
      report.workTree.ok = report.workTree.got === record.work.tree;
      if (!report.workTree.ok) problems.push(`tree_mismatch: work ${report.workTree.got ?? "absent"} != ${record.work.tree}`);
    }
    if (record.index.sha) check(INDEX_REF, record.index.sha);
    const indexTree = run(["cat-file", "-e", `${record.index.tree}^{tree}`]);
    report.indexTree.got = indexTree.status === 0 ? record.index.tree : null;
    report.indexTree.ok = report.indexTree.got != null;
    if (!report.indexTree.ok) problems.push(`tree_mismatch: index ${record.index.tree} absent`);
    const connected = run(["rev-list", "--objects", "--missing=error", "--quiet", "--all", "--stdin"], record.prerequisites.map((sha) => `^${sha}\n`).join(""));
    report.connectivity = connected.status === 0;
    if (!report.connectivity) problems.push(`connectivity: ${connected.stderr.trim().split("\n")[0] ?? "rev-list failed"}`);
  } catch (err) {
    problems.push(err instanceof Error ? err.message : String(err));
  }
  report.ok = problems.length === 0;
  return report;
}

/** Are the bundle's prerequisites still in its origin? One git call; the cheap check the retention pass runs every pass. */
export function checkWorkPrerequisites(originRepo: string, workRoot: string, cellId: string): { restorable: boolean | null; missing: string[]; prerequisites: number } {
  let record: WorkBundleRecord | null;
  try {
    record = readWorkRecord(workRoot, cellId);
  } catch {
    return { restorable: false, missing: [], prerequisites: 0 };
  }
  if (record == null) return { restorable: null, missing: [], prerequisites: 0 };
  if (!existsSync(originRepo)) return { restorable: false, missing: [...record.prerequisites], prerequisites: record.prerequisites.length };
  if (record.prerequisites.length === 0) return { restorable: true, missing: [], prerequisites: 0 };
  const check = tryGit(originRepo, ["cat-file", "--batch-check=%(objectname) %(objecttype)"], { input: record.prerequisites.join("\n") + "\n" });
  if (check.status !== 0) return { restorable: false, missing: [...record.prerequisites], prerequisites: record.prerequisites.length };
  const present = new Set(check.stdout.split("\n").map((l) => l.trim().split(" ")).filter(([, type]) => type === "commit").map(([sha]) => sha!));
  const missing = record.prerequisites.filter((sha) => !present.has(sha));
  return { restorable: missing.length === 0, missing, prerequisites: record.prerequisites.length };
}

export type WorkRewriteStatus = "rewrite" | "rewritten" | "unchanged" | "unrestorable" | "no_bundle" | "failed";

export interface WorkRewriteOutcome {
  status: WorkRewriteStatus;
  oldBytes: number;
  newBytes: number | null;
  oldPrerequisites: string[];
  newPrerequisites: string[];
  missing: string[];
  problems: string[];
}

/**
 * Cut an existing bundle against the landing targets without its Cell: the
 * old bundle is fetched into a scratch repository backed by the origin's
 * objects, every recorded ref is written there, and a new bundle is created
 * `--not` the landing targets, so the commits between them and the old
 * prerequisites come along from the origin. The new bundle is verified
 * exactly as a fresh one; with `apply` it replaces the old bundle (one
 * rename) and then the record (one rename). Any failure leaves the old pair
 * untouched. An old prerequisite the origin no longer holds makes the bundle
 * `unrestorable`, named with the missing commits.
 */
export function rewriteWorkBundle(originRepo: string, workRoot: string, cellId: string, opts: { receipts?: readonly LandingReceipt[]; upstream?: UpstreamRef | null; apply?: boolean; now?: () => number; timeoutMs?: number } = {}): WorkRewriteOutcome {
  const problems: string[] = [];
  const outcome = (status: WorkRewriteStatus, extra: Partial<WorkRewriteOutcome> = {}): WorkRewriteOutcome => ({ status, oldBytes: 0, newBytes: null, oldPrerequisites: [], newPrerequisites: [], missing: [], problems, ...extra });
  let record: WorkBundleRecord | null;
  try {
    record = readWorkRecord(workRoot, cellId);
  } catch (err) {
    problems.push(err instanceof Error ? err.message : String(err));
    return outcome("failed");
  }
  if (record == null) return outcome("no_bundle");
  const paths = workBundlePaths(workRoot, cellId);
  const oldBytes = statSync(paths.bundle).size;
  const base = { oldBytes, oldPrerequisites: [...record.prerequisites] };
  const originDirs = originObjectDirs(originRepo, opts.upstream);
  if (originDirs.length === 0) {
    problems.push(`origin_unreadable: ${originRepo}`);
    return outcome("failed", base);
  }
  const timeoutMs = opts.timeoutMs ?? 10 * 60_000;
  const scratch = mkdtempSync(join(tmpdir(), "hive-work-rewrite-"));
  try {
    const rw = join(scratch, "rewrite.git");
    const run = (args: string[], input?: string) => tryGit(scratch, ["--git-dir", rw, ...args], { input, timeoutMs });
    const mustRun = (args: string[], input?: string) => {
      const res = run(args, input);
      if (res.status !== 0) throw new WorkError("bundle", "git_failed", `git ${args.join(" ")} exited ${res.status}: ${res.stderr.trim()}`);
      return res.stdout.trim();
    };
    mustRun(["init", "--quiet", "--bare", rw]);
    mkdirSync(join(rw, "objects", "info"), { recursive: true });
    writeFileSync(join(rw, "objects", "info", "alternates"), originDirs.map((d) => `${d}\n`).join(""));
    const targets = new Set<string>(landingTargets(originRepo, opts.receipts ?? []));
    if (opts.upstream) targets.add(opts.upstream.sha);
    if (targets.size === 0) {
      problems.push("no_landing_target");
      return outcome("failed", base);
    }
    const missing = record.prerequisites.filter((sha) => run(["cat-file", "-e", `${sha}^{commit}`]).status !== 0);
    if (missing.length > 0) {
      problems.push(`prerequisites_missing_in_origin: ${missing.length} of ${record.prerequisites.length}`);
      return outcome("unrestorable", { ...base, missing });
    }
    const covered = record.prerequisites.every((sha) => [...targets].some((t) => run(["merge-base", "--is-ancestor", sha, t]).status === 0));
    if (covered) return outcome("unchanged", { ...base, newBytes: oldBytes, newPrerequisites: [...record.prerequisites] });
    const verify = run(["bundle", "verify", "--quiet", paths.bundle]);
    if (verify.status !== 0) {
      problems.push(`bundle_unverifiable: ${verify.stderr.trim()}`);
      return outcome("unrestorable", { ...base, missing });
    }
    mustRun(["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", paths.bundle, "+refs/*:refs/*"]);
    const refLines = [
      ...record.branches.map((b) => `update refs/heads/${b.name} ${b.sha}\n`),
      ...record.stashes.map((st, index) => `update ${STASH_NS}/${index} ${st.sha}\n`),
      `update ${HEAD_REF} ${record.head.sha}\n`,
      ...(record.work ? [`update ${WORK_REF} ${record.work.sha}\n`] : []),
      ...(record.index.sha ? [`update ${INDEX_REF} ${record.index.sha}\n`] : []),
    ];
    const refs = run(["update-ref", "--stdin"], refLines.join(""));
    if (refs.status !== 0) {
      problems.push(`refs_unresolvable: ${refs.stderr.trim().split("\n")[0] ?? ""}`);
      return outcome("unrestorable", { ...base, missing });
    }
    const positives = [...record.branches.map((b) => `refs/heads/${b.name}`), ...record.stashes.map((_s, index) => `${STASH_NS}/${index}`), HEAD_REF, ...(record.work ? [WORK_REF] : []), ...(record.index.sha ? [INDEX_REF] : [])];
    const tmpBundle = join(scratch, "rewritten.bundle");
    const created = run(["bundle", "create", "--quiet", tmpBundle, "--stdin"], [...positives.map((r) => `${r}\n`), ...[...targets].map((sha) => `^${sha}\n`)].join(""));
    if (created.status !== 0) {
      problems.push(`bundle_create_failed: ${created.stderr.trim().split("\n")[0] ?? ""}`);
      return outcome("failed", base);
    }
    const next: WorkBundleRecord = {
      ...record,
      prerequisites: bundlePrerequisites(tmpBundle),
      bundledRefs: bundleHeads(scratch, rw, tmpBundle, timeoutMs),
      boundary: [...targets],
      boundaryKind: "landing",
      bundleBytes: statSync(tmpBundle).size,
    };
    const report = verifyBundleAgainstOrigin(tmpBundle, next, originDirs[0]!, join(scratch, "verify.git"), timeoutMs);
    if (!report.ok) {
      problems.push(...report.problems);
      return outcome("failed", { ...base, newBytes: next.bundleBytes, newPrerequisites: next.prerequisites });
    }
    if (!opts.apply) return outcome("rewrite", { ...base, newBytes: next.bundleBytes, newPrerequisites: next.prerequisites });
    const staged = `${paths.bundle}.new`;
    copyFileSync(tmpBundle, staged);
    fsyncPath(staged);
    renameSync(staged, paths.bundle);
    fsyncPath(workRoot);
    writeDurable(paths.record, JSON.stringify({ ...next, rewrittenAt: (opts.now ?? Date.now)() }));
    fsyncPath(workRoot);
    return outcome("rewritten", { ...base, newBytes: next.bundleBytes, newPrerequisites: next.prerequisites });
  } catch (err) {
    problems.push(err instanceof Error ? err.message : String(err));
    return outcome("failed", base);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** `hive cell work verify`: the bundle of one Cell, checked against its origin in a throwaway directory; nothing is written anywhere else. */
export function verifyWorkBundle(originRepo: string, workRoot: string, cellId: string): WorkVerifyReport & { record: WorkBundleRecord | null } {
  const record = readWorkRecord(workRoot, cellId);
  const empty = (problem: string): WorkVerifyReport & { record: WorkBundleRecord | null } => ({ ok: false, bundleBytes: 0, prerequisites: { count: 0, missing: [] }, refs: [], workTree: { expected: null, got: null, ok: false }, indexTree: { expected: "", got: null, ok: false }, connectivity: false, problems: [problem], record });
  if (record == null) return empty("no_bundle");
  const originObjects = existsSync(originRepo) ? gitPath(originRepo, "objects") : null;
  if (originObjects == null) return empty(`origin_unreadable: ${originRepo}`);
  const scratch = mkdtempSync(join(tmpdir(), "hive-work-verify-"));
  try {
    return { ...verifyBundleAgainstOrigin(workBundlePaths(workRoot, cellId).bundle, record, originObjects, join(scratch, "verify.git")), record };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * Save everything git calls work in the Cell as one bundle under the work
 * root: every local commit no origin ref reaches, plus one commit holding
 * the working tree (tracked modifications and untracked, not ignored files)
 * and one holding the staged state when it differs. Built with a temporary
 * index and a shadow object store, so the Cell's worktree, index, HEAD,
 * refs and reflog are untouched. The bundle is verified by git, restored
 * into a throwaway repository backed by the origin's objects and compared
 * by tree hash, written with fsync and an atomic rename, and only then does
 * the record appear. The Cell is re-read afterwards: any change since the
 * capture discards the bundle and throws.
 */
export function bundleWork(
  spaceDir: string,
  originRepo: string,
  cellId: string,
  workRoot: string,
  opts: WorkBoundaryOptions & { leftoverPatterns?: readonly string[]; now?: () => number; maxBytes?: number | null; timeoutMs?: number; beforeVerify?: (bundlePath: string) => void } = {},
): WorkBundleRecord {
  const started = Date.now();
  const now = opts.now ?? Date.now;
  const refused = workRefusal(spaceDir);
  if (refused) throw new WorkError("bundle", refused.refusal, refused.detail ?? undefined);
  const head = headOf(spaceDir);
  if (head == null) throw new WorkError("bundle", "no_head");
  const cellObjects = gitPath(spaceDir, "objects");
  const originObjects = existsSync(originRepo) ? gitPath(originRepo, "objects") : null;
  if (cellObjects == null) throw new WorkError("bundle", "objects_unresolvable", spaceDir);
  if (originObjects == null) throw new WorkError("bundle", "origin_unreadable", originRepo);
  const leftoverPatterns = opts.leftoverPatterns ?? DEFAULT_LEFTOVER_PATTERNS;
  const paths = workBundlePaths(workRoot, cellId);
  mkdirSync(join(workRoot, "tmp"), { recursive: true });
  const scratch = mkdtempSync(join(workRoot, "tmp", `${cellId}-`));
  const timeoutMs = opts.timeoutMs ?? 10 * 60_000;
  try {
    const shadow = join(scratch, "shadow.git");
    must(scratch, ["init", "--quiet", "--bare", shadow], "bundle");
    const shadowObjects = join(shadow, "objects");
    mkdirSync(join(shadowObjects, "info"), { recursive: true });
    const alternateDirs = [cellObjects, ...originObjectDirs(originRepo, opts.upstream)];
    writeFileSync(join(shadowObjects, "info", "alternates"), alternateDirs.map((d) => `${d}\n`).join(""));
    const objectEnv = { GIT_OBJECT_DIRECTORY: shadowObjects, GIT_ALTERNATE_OBJECT_DIRECTORIES: alternatesValue(alternateDirs) };
    const inShadow = (args: string[], input?: string) => must(scratch, ["--git-dir", shadow, ...args], "bundle", { input, timeoutMs });

    const tree = workingTreeStatus(spaceDir, leftoverPatterns);
    const measure = measureWork(spaceDir, originRepo, { tree, leftoverPatterns, receipts: opts.receipts, upstream: opts.upstream, boundaryShas: opts.boundaryShas });
    if (opts.maxBytes != null && measure.capturedBytes > opts.maxBytes) throw new WorkError("bundle", "over_cap", `${measure.capturedBytes} > ${opts.maxBytes}`);
    const excluded = leftoverTopLevels(tree.leftovers, leftoverPatterns);
    const nested = nestedRepositories(spaceDir, excluded);
    if (nested.length > 0) throw new WorkError("bundle", "nested_repository", nested[0]);
    const workEnv = { ...objectEnv, GIT_INDEX_FILE: join(scratch, "work.index") };
    const stagedEnv = { ...objectEnv, GIT_INDEX_FILE: join(scratch, "staged.index") };
    const headTree = must(spaceDir, ["rev-parse", `${head.sha}^{tree}`], "bundle");
    const workTree = workingTreeObject(spaceDir, workEnv.GIT_INDEX_FILE, workEnv, excluded, "bundle");
    const linked = addedGitlinks(spaceDir, workEnv, head.sha, "bundle");
    if (linked.length > 0) throw new WorkError("bundle", "nested_repository", linked[0]);
    const indexTree = stagedTreeObject(spaceDir, stagedEnv.GIT_INDEX_FILE, stagedEnv, "bundle");
    const stamp = new Date(now()).toISOString();
    const work = workTree === headTree ? null : { sha: must(spaceDir, ["commit-tree", workTree, "-p", head.sha, "-m", `hive work ${cellId} ${stamp}`], "bundle", { env: objectEnv }), tree: workTree };
    const indexSha = indexTree === headTree || indexTree === workTree ? null : must(spaceDir, ["commit-tree", indexTree, "-p", head.sha, "-m", `hive index ${cellId} ${stamp}`], "bundle", { env: objectEnv });
    const branches = localBranches(spaceDir);
    const stashes = listStashes(spaceDir);
    const cut = workBoundary(spaceDir, originRepo, opts);
    const boundary = cut.shas;
    const boundarySet = new Set(boundary);

    const refLines = [
      ...branches.map((b) => `update refs/heads/${b.name} ${b.sha}\n`),
      ...stashes.map((s, index) => `update ${STASH_NS}/${index} ${s.sha}\n`),
      `update ${HEAD_REF} ${head.sha}\n`,
      ...(work ? [`update ${WORK_REF} ${work.sha}\n`] : []),
      ...(indexSha ? [`update ${INDEX_REF} ${indexSha}\n`] : []),
    ];
    inShadow(["update-ref", "--stdin"], refLines.join(""));
    const positives = [...branches.filter((b) => !boundarySet.has(b.sha)).map((b) => `refs/heads/${b.name}`), ...stashes.map((_s, index) => `${STASH_NS}/${index}`), ...(boundarySet.has(head.sha) ? [] : [HEAD_REF]), ...(work ? [WORK_REF] : []), ...(indexSha ? [INDEX_REF] : [])];
    if (positives.length === 0) throw new WorkError("bundle", "nothing_to_bundle");
    const tmpBundle = join(scratch, "work.bundle");
    inShadow(["bundle", "create", "--quiet", tmpBundle, "--stdin"], [...positives.map((r) => `${r}\n`), ...boundary.map((sha) => `^${sha}\n`)].join(""));
    opts.beforeVerify?.(tmpBundle);
    inShadow(["bundle", "verify", "--quiet", tmpBundle]);
    const prerequisites = bundlePrerequisites(tmpBundle);
    const expected: WorkBundleRecord = {
      version: WORK_RECORD_VERSION,
      cellId,
      createdAt: 0,
      head,
      branches,
      stashes,
      work,
      index: { sha: indexSha, tree: indexTree },
      prerequisites,
      bundledRefs: bundleHeads(scratch, shadow, tmpBundle, timeoutMs),
      boundary,
      boundaryKind: cut.kind,
      excluded,
      infoExclude: null,
      commits: measure.commits,
      paths: measure.paths,
      capturedBytes: measure.capturedBytes,
      bundleBytes: 0,
      elapsedMs: 0,
    };
    const verified = verifyBundleAgainstOrigin(tmpBundle, expected, originObjects, join(scratch, "verify.git"), timeoutMs);
    if (!verified.ok) throw new WorkError("verify", verified.problems[0]?.split(":")[0] ?? "verify_failed", verified.problems.join("; "));

    const bundleBytes = statSync(tmpBundle).size;
    fsyncPath(tmpBundle);
    mkdirSync(workRoot, { recursive: true });
    const record: WorkBundleRecord = {
      ...expected,
      createdAt: now(),
      infoExclude: (() => {
        const path = gitPath(spaceDir, "info/exclude");
        try {
          return path && existsSync(path) ? readFileSync(path, "utf8") : null;
        } catch {
          return null;
        }
      })(),
      bundleBytes,
    };
    rmSync(paths.record, { force: true });
    renameSync(tmpBundle, paths.bundle);
    fsyncPath(workRoot);

    const recheckEnv = { ...objectEnv, GIT_INDEX_FILE: join(scratch, "recheck.index") };
    const again = workingTreeObject(spaceDir, recheckEnv.GIT_INDEX_FILE, recheckEnv, excluded, "write");
    const headAgain = headOf(spaceDir);
    const branchesAgain = JSON.stringify(localBranches(spaceDir));
    const stashesAgain = JSON.stringify(listStashes(spaceDir));
    if (again !== workTree || headAgain?.sha !== head.sha || headAgain.branch !== head.branch || branchesAgain !== JSON.stringify(branches) || stashesAgain !== JSON.stringify(stashes)) {
      unlinkSync(paths.bundle);
      throw new WorkError("write", "changed_during_capture");
    }
    record.elapsedMs = Date.now() - started;
    writeDurable(paths.record, JSON.stringify(record));
    fsyncPath(workRoot);
    return record;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
    removeIfEmpty(join(workRoot, "tmp"));
  }
}

function removeIfEmpty(dir: string): void {
  try {
    rmdirSync(dir);
  } catch {
    return;
  }
}

function dropRestoreRefs(spaceDir: string): void {
  const listed = tryGit(spaceDir, ["for-each-ref", "--format=%(refname)", `${RESTORE_NS}/`]);
  if (listed.status !== 0) return;
  const lines = listed.stdout.split("\n").map((l) => l.trim()).filter((l) => l.startsWith(`${RESTORE_NS}/`));
  if (lines.length === 0) return;
  tryGit(spaceDir, ["update-ref", "--stdin"], { input: lines.map((ref) => `delete ${ref}\n`).join("") });
}

/**
 * Put the bundled work back into a fresh checkout: local branches at their
 * recorded tips, HEAD where it was (branch or detached), the working tree as
 * captured and the index as staged, so `git status` and `git diff` read as
 * they did. The checkout must be clean and at the provisioned commit. The
 * result is verified by tree hash; only a verified restore lets the caller
 * drop the bundle.
 */
export function restoreWork(spaceDir: string, workRoot: string, cellId: string, opts: { expectedHead?: string | null; timeoutMs?: number } = {}): WorkRestoreOutcome {
  const skip = (reason: string): WorkRestoreOutcome => ({ status: "skipped", verified: false, reason, commits: 0, paths: 0 });
  let record: WorkBundleRecord | null;
  try {
    record = readWorkRecord(workRoot, cellId);
  } catch (err) {
    return { status: "failed", verified: false, reason: err instanceof Error ? err.message : String(err), commits: 0, paths: 0 };
  }
  if (record == null) return skip("no_bundle");
  const fail = (reason: string): WorkRestoreOutcome => ({ status: "failed", verified: false, reason, commits: record!.commits, paths: record!.paths });
  const { bundle } = workBundlePaths(workRoot, cellId);
  const head = revParse(spaceDir, "HEAD");
  if (head == null) return skip("no_head");
  if (opts.expectedHead != null && head !== opts.expectedHead) return skip("head_mismatch");
  const status = tryGit(spaceDir, ["status", "--porcelain", "--untracked-files=normal"]);
  if (status.status !== 0 || status.stdout.trim().length > 0) return skip("space_dirty");
  const timeoutMs = opts.timeoutMs ?? 10 * 60_000;
  try {
    const verify = tryGit(spaceDir, ["bundle", "verify", "--quiet", bundle], { timeoutMs });
    if (verify.status !== 0) return fail(`bundle_unverifiable: ${verify.stderr.trim()}`);
    const fetched = tryGit(spaceDir, ["fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", bundle, `+refs/*:${RESTORE_NS}/*`], { timeoutMs });
    if (fetched.status !== 0) return fail(`fetch_failed: ${fetched.stderr.trim()}`);
    const present = (sha: string) => tryGit(spaceDir, ["cat-file", "-e", `${sha}^{commit}`]).status === 0;
    for (const b of record.branches) if (!present(b.sha)) return fail(`missing_commit: refs/heads/${b.name} ${b.sha}`);
    for (const s of record.stashes) if (!present(s.sha)) return fail(`missing_commit: stash ${s.sha}`);
    if (!present(record.head.sha)) return fail(`missing_commit: HEAD ${record.head.sha}`);
    if (record.work && !present(record.work.sha)) return fail(`missing_commit: work ${record.work.sha}`);
    if (record.index.sha && !present(record.index.sha)) return fail(`missing_commit: index ${record.index.sha}`);
    const treePresent = (tree: string) => tryGit(spaceDir, ["cat-file", "-e", `${tree}^{tree}`]).status === 0;
    if (!treePresent(record.index.tree)) return fail(`missing_tree: index ${record.index.tree}`);

    must(spaceDir, ["update-ref", "--stdin"], "restore", { input: record.branches.map((b) => `update refs/heads/${b.name} ${b.sha}\n`).join("") });
    if (record.head.branch != null) must(spaceDir, ["symbolic-ref", "HEAD", `refs/heads/${record.head.branch}`], "restore");
    else must(spaceDir, ["update-ref", "--no-deref", "HEAD", record.head.sha], "restore");
    must(spaceDir, ["reset", "--quiet", "--hard", "HEAD"], "restore", { timeoutMs });
    if (record.work) must(spaceDir, ["read-tree", "-m", "-u", record.work.tree], "restore", { timeoutMs });
    must(spaceDir, ["read-tree", record.index.tree], "restore", { timeoutMs });
    tryGit(spaceDir, ["update-index", "-q", "--refresh"], { timeoutMs });
    for (const s of [...record.stashes].reverse()) must(spaceDir, ["stash", "store", "-m", s.message, s.sha], "restore");
    if (record.infoExclude != null) {
      const path = gitPath(spaceDir, "info/exclude");
      if (path) {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, record.infoExclude);
      }
    }
    dropRestoreRefs(spaceDir);
    const verified = verifyRestoredWork(spaceDir, record);
    return { status: "restored", verified: verified == null, reason: verified, commits: record.commits, paths: record.paths };
  } catch (err) {
    dropRestoreRefs(spaceDir);
    return fail(err instanceof Error ? err.message : String(err));
  }
}

/** Null when the checkout reads exactly as the record says; else what differs. */
export function verifyRestoredWork(spaceDir: string, record: WorkBundleRecord): string | null {
  const head = headOf(spaceDir);
  if (head == null || head.sha !== record.head.sha || head.branch !== record.head.branch) return `head: ${JSON.stringify(head)} != ${JSON.stringify(record.head)}`;
  const branches = localBranches(spaceDir);
  for (const b of record.branches) {
    const got = branches.find((x) => x.name === b.name);
    if (got?.sha !== b.sha) return `branch ${b.name}: ${got?.sha ?? "absent"} != ${b.sha}`;
  }
  const stashes = listStashes(spaceDir);
  if (JSON.stringify(stashes) !== JSON.stringify(record.stashes)) return `stashes ${JSON.stringify(stashes)} != ${JSON.stringify(record.stashes)}`;
  const scratch = mkdtempSync(join(tmpdir(), "hive-work-verify-"));
  try {
    const objects = gitPath(spaceDir, "objects");
    if (objects == null) return "objects_unresolvable";
    const shadowObjects = join(scratch, "objects");
    mkdirSync(join(shadowObjects, "info"), { recursive: true });
    writeFileSync(join(shadowObjects, "info", "alternates"), `${objects}\n`);
    const env = { GIT_OBJECT_DIRECTORY: shadowObjects, GIT_ALTERNATE_OBJECT_DIRECTORIES: alternatesValue([objects]), GIT_INDEX_FILE: join(scratch, "work.index") };
    const headTree = must(spaceDir, ["rev-parse", `${record.head.sha}^{tree}`], "verify");
    const expectWork = record.work?.tree ?? headTree;
    const gotWork = workingTreeObject(spaceDir, env.GIT_INDEX_FILE, env, record.excluded, "verify");
    if (gotWork !== expectWork) return `working tree ${gotWork} != ${expectWork}`;
    const stagedEnv = { ...env, GIT_INDEX_FILE: join(scratch, "staged.index") };
    const gotIndex = stagedTreeObject(spaceDir, stagedEnv.GIT_INDEX_FILE, stagedEnv, "verify");
    if (gotIndex !== record.index.tree) return `index ${gotIndex} != ${record.index.tree}`;
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
