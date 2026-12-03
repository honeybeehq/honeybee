/**
 * Plain-git plumbing for the cell driver (WP5, spec 05).
 *
 * A1 ruling: no Kaia anywhere in v2 — everything the cell driver needs from
 * git is a few hundred lines of plain plumbing, executed synchronously with a
 * pinned, deterministic environment (no user global/system config, no hooks).
 */
import { spawnSync } from "node:child_process";
import { type Dirent, existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { devNull } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import type { LocalRepoIdentity } from "../../core/src/types.ts";
import { assertHostGitVersion, refuseMissingGitObjects, hasMissingGitObjects } from "../../core/src/hostGitRuntime.ts";

export class GitError extends Error {
  readonly args: string[];
  readonly exitCode: number | null;
  readonly stderr: string;

  constructor(args: string[], exitCode: number | null, stderr: string) {
    super(`git ${args.join(" ")} failed (exit ${exitCode}): ${stderr.trim()}`);
    this.name = "GitError";
    this.args = args;
    this.exitCode = exitCode;
    this.stderr = stderr;
  }
}

export const hostGitConfig: ReadonlyArray<readonly [string, string]> = [
  ["core.fsmonitor", "false"],
  ["core.gitProxy", ""],
  ["core.askPass", ""],
  ["credential.helper", ""],
  ["gpg.program", "/bin/false"],
  ["gpg.ssh.program", "/bin/false"],
  ["commit.gpgsign", "false"],
  ["core.hooksPath", devNull],
  ["submodule.recurse", "false"],
  ["diff.ignoreSubmodules", "all"],
  ["tag.gpgsign", "false"],
  ["log.showSignature", "false"],
  ["core.alternateRefsCommand", ""],
];

const REPO_LOCAL_EXEC_CONFIG: ReadonlyArray<readonly [RegExp, string]> = [
  [/^filter\..+\.(?:clean|smudge|process)$/iu, ""],
  [/^filter\..+\.required$/iu, "false"],
  [/^diff\..+\.(?:textconv|command)$/iu, ""],
  [/^merge\..+\.driver$/iu, ""],
  [/^diff\.external$/iu, ""],
];

const READ_ONLY_VERBS = new Set([
  "cat-file", "config", "count-objects", "for-each-ref", "init", "log", "merge-base", "remote", "rev-list",
  "rev-parse", "show-ref", "symbolic-ref", "update-ref", "var",
]);

function subcommandOf(args: readonly string[]): string | undefined {
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === "-c" || arg === "-C" || arg === "--git-dir" || arg === "--work-tree") {
      index += 1;
      continue;
    }
    if (!arg.startsWith("-")) return arg;
  }
  return undefined;
}

const EXEC_CONFIG_HINT = /filter|textconv|command|driver|external|include/iu;
const CONFIG_SCOPES = new Set(["system", "global", "local", "worktree", "command"]);

function readIfPresent(path: string): string | null {
  try {
    if (!lstatSync(path).isFile()) return null;
    return readFileSync(path, "utf8");
  } catch (error) {
    return (error as { code?: string }).code === "ENOENT" ? "" : null;
  }
}

export function repoLocalConfigText(cwd: string): string | null {
  const dotGit = join(cwd, ".git");
  let gitDir = dotGit;
  try {
    const info = lstatSync(dotGit);
    if (info.isSymbolicLink()) return null;
    if (info.isFile()) {
      const pointer = /^gitdir:\s*(.+)$/mu.exec(readFileSync(dotGit, "utf8"));
      if (!pointer) return null;
      gitDir = resolve(cwd, pointer[1]!.trim());
    }
  } catch {
    return "";
  }
  const parts: string[] = [];
  for (const name of ["config", "config.worktree"]) {
    const text = readIfPresent(join(gitDir, name));
    if (text === null) return null;
    parts.push(text);
  }
  const commonDir = readIfPresent(join(gitDir, "commondir"));
  if (commonDir === null) return null;
  if (commonDir.trim().length > 0) {
    const text = readIfPresent(join(resolve(gitDir, commonDir.trim()), "config"));
    if (text === null) return null;
    parts.push(text);
  }
  return parts.join("\n");
}

export function parseConfigListing(listing: string): Array<readonly [scope: string, key: string]> {
  const fields = listing.split("\0");
  if (fields.length % 2 !== 1 || fields[fields.length - 1] !== "") {
    throw new Error("git config listing is not scope/record pairs");
  }
  const entries: Array<readonly [string, string]> = [];
  for (let index = 0; index + 1 < fields.length; index += 2) {
    const scope = fields[index]!;
    if (!CONFIG_SCOPES.has(scope)) throw new Error(`git config listing has an unknown scope field: ${JSON.stringify(scope)}`);
    const record = fields[index + 1]!;
    const split = record.indexOf("\n");
    entries.push([scope, split < 0 ? record : record.slice(0, split)]);
  }
  return entries;
}

export function repoLocalExecOverrides(cwd: string, env: Record<string, string>): Array<readonly [string, string]> {
  const localConfig = repoLocalConfigText(cwd);
  if (localConfig !== null && !EXEC_CONFIG_HINT.test(localConfig)) return [];
  const args = ["config", "--list", "--show-scope", "--includes", "-z"];
  const probe = spawnSync("git", args, { cwd, encoding: "utf8", env, maxBuffer: 64 * 1024 * 1024, timeout: 10_000 });
  if (probe.error) throw probe.error;
  if (probe.status !== 0) throw new GitError(args, probe.status, probe.stderr ?? "");
  const overrides = new Map<string, string>();
  for (const [scope, key] of parseConfigListing(probe.stdout ?? "")) {
    if (scope !== "local" && scope !== "worktree") continue;
    for (const [pattern, value] of REPO_LOCAL_EXEC_CONFIG) if (pattern.test(key)) overrides.set(key, value);
  }
  return [...overrides];
}

export function hostGitEnv(base: Record<string, string>, overrides: ReadonlyArray<readonly [string, string]> = []): Record<string, string> {
  const env = { ...base };
  const existing = Number.parseInt(env.GIT_CONFIG_COUNT ?? "0", 10);
  const offset = Number.isFinite(existing) && existing > 0 ? existing : 0;
  const entries = [...hostGitConfig, ...overrides];
  entries.forEach(([key, value], index) => {
    env[`GIT_CONFIG_KEY_${offset + index}`] = key;
    env[`GIT_CONFIG_VALUE_${offset + index}`] = value;
  });
  env.GIT_CONFIG_COUNT = String(offset + entries.length);
  env.GIT_NO_LAZY_FETCH = "1";
  env.GIT_NO_REPLACE_OBJECTS = "1";
  return env;
}

/**
 * Deterministic environment for every driver-run git command: the user's
 * global/system config never leaks into cell operations (gpg signing, hooks
 * templates, fsmonitor daemons), and merge/rebase commits the driver mints
 * carry a fixed identity.
 */
export function gitEnv(extra: Record<string, string> = {}): Record<string, string> {
  return {
    ...(process.env as Record<string, string>),
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_SYSTEM: devNull,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_ALLOW_PROTOCOL: "file",
    GIT_TERMINAL_PROMPT: "0",
    GIT_AUTHOR_NAME: "hive-cell",
    GIT_AUTHOR_EMAIL: "cell@hive.invalid",
    GIT_COMMITTER_NAME: "hive-cell",
    GIT_COMMITTER_EMAIL: "cell@hive.invalid",
    ...extra,
    GIT_NO_LAZY_FETCH: "1",
    GIT_NO_REPLACE_OBJECTS: "1",
  };
}

export interface GitResult {
  missingObjects?:boolean;
  status: number | null;
  stdout: string;
  stderr: string;
}

/** Run git, returning the result without throwing. */
export function tryGit(cwd: string, args: string[], opts: { env?: Record<string, string>; input?: string; timeoutMs?: number; stdoutFd?: number } = {}): GitResult {
  const env = gitEnv(opts.env);
  assertHostGitVersion(cwd, env);
  const verb = subcommandOf(args);
  const overrides = verb !== undefined && READ_ONLY_VERBS.has(verb) ? [] : repoLocalExecOverrides(cwd, env);
  const res = spawnSync("git", args, { cwd, encoding: "utf8", env: hostGitEnv(env, overrides), input: opts.input, timeout: opts.timeoutMs, maxBuffer: 64 * 1024 * 1024, ...(opts.stdoutFd === undefined ? {} : { stdio: ["pipe", opts.stdoutFd, "pipe"] as ["pipe", number, "pipe"] }) });
  if (res.error) throw res.error; // git binary missing — a machine boundary, not a git failure
  const missingObjects=hasMissingGitObjects(res.status,res.stderr??"");
  return { ...(missingObjects?{missingObjects:true}:{}), status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

/** Run git; non-zero exit throws GitError. Returns trimmed stdout. */
export function git(cwd: string, args: string[]): string {
  const res = tryGit(cwd, args);
  if (res.status !== 0) {refuseMissingGitObjects(res.status,res.stderr);throw new GitError(args, res.status, res.stderr);}
  return res.stdout.trim();
}

export function adoptOriginRemote(originRepo: string, spaceDir: string, opts: { trackingRefs?: boolean } = {}): void {
  const remote = tryGit(originRepo, ["remote", "get-url", "origin"]);
  const url = remote.status === 0 ? remote.stdout.trim() : "";
  if (url.length === 0) return;
  const existing = tryGit(spaceDir, ["remote", "get-url", "origin"]).status === 0;
  git(spaceDir, ["remote", existing ? "set-url" : "add", "--", "origin", url]);
  const push = tryGit(originRepo, ["remote", "get-url", "--push", "origin"]);
  const pushUrl = push.status === 0 ? push.stdout.trim() : "";
  if (pushUrl.length > 0 && pushUrl !== url) git(spaceDir, ["remote", "set-url", "--push", "--", "origin", pushUrl]);
  if (opts.trackingRefs === true) adoptOriginTrackingRefs(originRepo, spaceDir);
}

const OBJECT_NAME = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

function adoptOriginTrackingRefs(originRepo: string, spaceDir: string): void {
  const upstream = tryGit(originRepo, ["rev-parse", "@{upstream}", "--symbolic-full-name", "@{upstream}"]);
  const [upstreamTip, upstreamRef] = upstream.status === 0 ? upstream.stdout.split("\n") : [];
  const onOrigin = upstreamRef?.startsWith("refs/remotes/origin/") === true && upstreamTip != null && OBJECT_NAME.test(upstreamTip);
  const tip = onOrigin ? upstreamTip as string : null;
  const trackingRef = onOrigin ? upstreamRef as string : null;
  const localRef = trackingRef == null ? null : `refs/heads/${trackingRef.slice("refs/remotes/origin/".length)}`;
  const listed = tryGit(spaceDir, [
    "for-each-ref", "--format=%(refname) %(objectname) %(symref)", "refs/remotes/origin/", ...(localRef == null ? [] : [localRef]),
  ]);
  const refs = (listed.status === 0 ? listed.stdout.split("\n") : [])
    .filter((line) => line.length > 0)
    .map((line) => {
      const [name, sha, symref] = line.split(" ");
      return { name: name as string, sha: sha as string, symref: symref ?? "" };
    });
  const deletes = refs
    .filter((ref) => ref.name.startsWith("refs/remotes/origin/") && ref.name !== trackingRef)
    .filter((ref) => trackingRef == null || ref.symref !== trackingRef)
    .map((ref) => `delete ${ref.name}\n`);
  const updates: string[] = [];
  if (trackingRef != null && tip != null) {
    updates.push(`update ${trackingRef} ${tip}\n`);
    const local = refs.find((ref) => ref.name === localRef);
    if (local != null && local.sha !== tip && isAncestor(spaceDir, local.sha, tip)) {
      updates.push(`update ${localRef} ${tip} ${local.sha}\n`);
    }
  }
  if (deletes.length + updates.length === 0) return;
  const applied = tryGit(spaceDir, ["update-ref", "--no-deref", "--stdin"], { input: [...deletes, ...updates].join("") });
  if (applied.status !== 0 && deletes.length > 0) {
    tryGit(spaceDir, ["update-ref", "--no-deref", "--stdin"], { input: deletes.join("") });
  }
}

/** rev-parse a ref; null when it does not resolve. */
export function revParse(repo: string, ref: string): string | null {
  const res = tryGit(repo, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
  return res.status === 0 ? res.stdout.trim() : null;
}

/** True iff `ancestor` is an ancestor of (or equal to) `descendant`. */
export function isAncestor(repo: string, ancestor: string, descendant: string): boolean {
  const res = tryGit(repo, ["merge-base", "--is-ancestor", ancestor, descendant]);
  return res.status === 0;
}

/** True iff the commit object exists in the repo. */
export function hasCommit(repo: string, sha: string): boolean {
  const res = tryGit(repo, ["cat-file", "-e", `${sha}^{commit}`]);
  return res.status === 0;
}

export function reachableFromRefs(repo: string, sha: string): boolean {
  if (!hasCommit(repo, sha)) return false;
  const res = tryGit(repo, ["for-each-ref", "--count=1", "--format=%(refname)", "--contains", sha, "refs/heads/", "refs/tags/", "refs/remotes/"]);
  return res.status === 0 && res.stdout.trim().length > 0;
}

/** Realpath of `git rev-parse --git-common-dir` — same-node repo identity. */
export function gitCommonDirRealpath(repo: string): string | null {
  if (!existsSync(repo)) return null;
  const res = tryGit(repo, ["rev-parse", "--git-common-dir"]);
  if (res.status !== 0) return null;
  const raw = res.stdout.trim();
  if (raw.length === 0) return null;
  const abs = isAbsolute(raw) ? raw : resolve(repo, raw);
  try {
    return realpathSync(abs);
  } catch {
    return abs;
  }
}

export function gitObjectFormat(repo: string): LocalRepoIdentity["objectFormat"] {
  const res = tryGit(repo, ["rev-parse", "--show-object-format"]);
  return res.status === 0 && res.stdout.trim() === "sha256" ? "sha256" : "sha1";
}

export function localRepoIdentity(repo: string): LocalRepoIdentity | null {
  const dir = gitCommonDirRealpath(repo);
  if (!dir) return null;
  return { version: 1, gitCommonDirRealpath: dir, objectFormat: gitObjectFormat(repo) };
}

/** The branch HEAD symbolically points at (short name), or null when detached. */
export function currentBranch(repo: string): string | null {
  const res = tryGit(repo, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  return res.status === 0 ? res.stdout.trim() : null;
}

/** `git status --porcelain` — empty string means a clean working tree. */
export function porcelainStatus(repo: string): string {
  return git(repo, ["status", "--porcelain", "--ignore-submodules=all"]);
}

/** Full ref set of a repo (`git for-each-ref`), for bit-identical assertions. */
export function refSet(repo: string): string {
  return git(repo, ["for-each-ref", "--format=%(refname) %(objectname)"]);
}

function gitDirOf(spaceDir: string): string | null {
  const dotGit = join(spaceDir, ".git");
  try {
    if (lstatSync(dotGit).isDirectory()) return dotGit;
    const pointer = readFileSync(dotGit, "utf8").match(/^gitdir:\s*(.+)$/m)?.[1]?.trim();
    return pointer ? resolve(spaceDir, pointer) : null;
  } catch {
    return null;
  }
}

function entriesOf(dir: string): Dirent[] {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

function lockUnder(dir: string, rel: string, depth: number): string | null {
  for (const entry of entriesOf(dir)) {
    const path = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.name.endsWith(".lock")) return path;
    if (entry.isDirectory() && depth > 0) {
      const found = lockUnder(join(dir, entry.name), path, depth - 1);
      if (found) return found;
    }
  }
  return null;
}

export function gitWriteInProgress(spaceDir: string): string | null {
  const gitDir = gitDirOf(spaceDir);
  if (gitDir == null || !existsSync(gitDir)) return null;
  for (const entry of entriesOf(gitDir)) {
    if (entry.name.endsWith(".lock") || entry.name === "gc.pid") return `.git/${entry.name}`;
  }
  const refLock = lockUnder(join(gitDir, "refs"), "refs", 16);
  if (refLock) return `.git/${refLock}`;
  for (const entry of entriesOf(join(gitDir, "objects"))) {
    if (entry.name.startsWith("incoming-") || entry.name.endsWith(".lock")) return `.git/objects/${entry.name}`;
  }
  for (const entry of entriesOf(join(gitDir, "objects", "pack"))) {
    if (entry.name.startsWith("tmp_") || entry.name.startsWith(".tmp-") || entry.name.endsWith(".lock")) return `.git/objects/pack/${entry.name}`;
  }
  const infoLock = lockUnder(join(gitDir, "objects", "info"), "objects/info", 2);
  return infoLock ? `.git/${infoLock}` : null;
}

const GIT_WRITE_TOGETHER_MS = 5;

export function gitLastWrite(spaceDir: string): { path: string; at: number } | null {
  const gitDir = gitDirOf(spaceDir);
  if (gitDir == null || !existsSync(gitDir)) return null;
  const seen: { path: string; at: number }[] = [];
  const consider = (abs: string, rel: string) => {
    try {
      seen.push({ path: rel, at: lstatSync(abs).mtimeMs });
    } catch {}
  };
  consider(gitDir, ".git");
  for (const entry of entriesOf(gitDir)) {
    if (entry.isFile()) consider(join(gitDir, entry.name), `.git/${entry.name}`);
  }
  for (const sub of ["refs", "refs/heads", "refs/remotes", "refs/tags", "logs", "logs/refs", "logs/refs/heads", "objects", "objects/pack", "objects/info"]) consider(join(gitDir, sub), `.git/${sub}`);
  consider(join(gitDir, "logs", "HEAD"), ".git/logs/HEAD");
  for (const entry of entriesOf(join(gitDir, "objects"))) {
    if (entry.isDirectory() && entry.name.length === 2) consider(join(gitDir, "objects", entry.name), `.git/objects/${entry.name}`);
  }
  for (const entry of entriesOf(join(gitDir, "refs", "remotes"))) {
    if (entry.isDirectory()) consider(join(gitDir, "refs", "remotes", entry.name), `.git/refs/remotes/${entry.name}`);
  }
  return newestWrite(seen);
}

function newestWrite(seen: ReadonlyArray<{ path: string; at: number }>): { path: string; at: number } | null {
  let newest: { path: string; at: number } | null = null;
  for (const write of seen) if (newest == null || write.at >= newest.at) newest = write;
  if (newest == null) return null;
  const depth = (path: string) => path.split("/").length;
  let reported = newest;
  for (const write of seen) {
    if (!write.path.startsWith(`${newest.path}/`) || newest.at - write.at > GIT_WRITE_TOGETHER_MS) continue;
    if (depth(write.path) > depth(reported.path) || (depth(write.path) === depth(reported.path) && write.at > reported.at)) reported = write;
  }
  return { path: reported.path, at: newest.at };
}
