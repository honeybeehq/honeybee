import { lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { agyMcpConfigDocument, type AgyMcpServerEntry } from "../../adapters/src/agyMcpConfig.ts";

export const AGY_SESSIONS_DIR = ".gemini-sessions";
const MCP_CONFIG = "mcp_config.json";
const CONFIG = "config";
const CLI = "antigravity-cli";
const MCP = "mcp";
const SAFE_BEE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;
// SQLite names a database's -wal, -shm and -journal after the real file a link
// points at. A link to one of them is never read through a linked database,
// and beside a database the session owns it would hand SQLite another
// database's log.
const SQLITE_SIDECAR = /-(?:wal|shm|journal)$/u;

export function agySessionGeminiDir(accountGeminiDir: string, beeId: string): string {
  if (!SAFE_BEE_ID.test(beeId)) throw new Error(`agy session folder: ${JSON.stringify(beeId)} is not a safe folder name`);
  return join(dirname(accountGeminiDir), AGY_SESSIONS_DIR, beeId);
}

function linkEntries(from: string, to: string, own: (name: string) => boolean): void {
  let names: string[];
  try {
    names = readdirSync(from);
  } catch {
    return;
  }
  for (const name of names) {
    if (own(name)) continue;
    const target = join(from, name);
    const path = join(to, name);
    let info;
    try {
      info = lstatSync(path);
    } catch {
      symlinkSync(target, path);
      continue;
    }
    if (!info.isSymbolicLink() || readlinkSync(path) === target) continue;
    rmSync(path, { force: true });
    symlinkSync(target, path);
  }
}

// A folder of the session's own. A link left at the path (a session folder
// made before the session owned this folder) is removed, never followed: what
// it pointed at stays the account's.
function ownDir(path: string): void {
  let link = false;
  try {
    link = lstatSync(path).isSymbolicLink();
  } catch {
    link = false;
  }
  if (link) unlinkSync(path);
  mkdirSync(path, { recursive: true, mode: 0o700 });
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

export function prepareAgySessionGeminiDir(accountGeminiDir: string, beeId: string, servers: Readonly<Record<string, AgyMcpServerEntry>>): string {
  const dir = agySessionGeminiDir(accountGeminiDir, beeId);
  const config = join(dir, CONFIG);
  const cli = join(dir, CLI);
  mkdirSync(config, { recursive: true, mode: 0o700 });
  ownDir(cli);
  ownDir(join(cli, MCP));
  linkEntries(accountGeminiDir, dir, (name) => name === CONFIG || name === CLI);
  linkEntries(join(accountGeminiDir, CONFIG), config, (name) => name === MCP_CONFIG);
  linkEntries(join(accountGeminiDir, CLI), cli, (name) => name === MCP || SQLITE_SIDECAR.test(name));
  const file = join(config, MCP_CONFIG);
  const staged = `${file}.${process.pid}.tmp`;
  writeFileSync(staged, agyMcpConfigDocument(readText(join(accountGeminiDir, CONFIG, MCP_CONFIG)), servers), { mode: 0o600 });
  renameSync(staged, file);
  return dir;
}

export function removeAgySessionGeminiDirs(accountHomes: readonly string[], beeId: string): number {
  if (!SAFE_BEE_ID.test(beeId)) return 0;
  let removed = 0;
  for (const home of accountHomes) {
    const dir = join(home, AGY_SESSIONS_DIR, beeId);
    try {
      lstatSync(dir);
    } catch {
      continue;
    }
    rmSync(dir, { recursive: true, force: true });
    removed += 1;
  }
  return removed;
}
