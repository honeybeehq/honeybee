import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { Carry } from "./app.ts";
import { runtimeRootOf } from "../../daemon/src/handoverMarker.ts";
import { CLIENT_NAME } from "./name.ts";

export const REEXEC_ENV = `${CLIENT_NAME.toUpperCase()}_REEXEC`;
export const CARRY_ENV = `${CLIENT_NAME.toUpperCase()}_CARRY`;

const CARRY_DIR = new RegExp(`^${CLIENT_NAME}-carry-[A-Za-z0-9]{6}$`);

export function putCarry(carry: Carry): string {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), `${CLIENT_NAME}-carry-`));
  const file = join(dir, "carry.json");
  writeFileSync(file, JSON.stringify(carry), { mode: 0o600 });
  return file;
}

export function ownCarryDir(file: string, uid: number = process.getuid?.() ?? -1): string | null {
  const dir = dirname(file);
  if (basename(file) !== "carry.json" || !CARRY_DIR.test(basename(dir))) return null;
  try {
    if (dirname(dir) !== realpathSync(tmpdir())) return null;
    const folder = lstatSync(dir);
    const entry = lstatSync(file);
    if (!folder.isDirectory() || folder.isSymbolicLink() || folder.uid !== uid || (folder.mode & 0o077) !== 0) return null;
    if (!entry.isFile() || entry.isSymbolicLink() || entry.uid !== uid) return null;
    return dir;
  } catch {
    return null;
  }
}

export function takeCarry(env: Record<string, string | undefined>): Carry | null {
  const file = env[CARRY_ENV];
  delete env[CARRY_ENV];
  if (!file) return null;
  const dir = ownCarryDir(file);
  if (dir === null) return null;
  try {
    const carry = JSON.parse(readFileSync(file, "utf8")) as Carry;
    return carry && typeof carry === "object" && Array.isArray(carry.sessions) ? carry : null;
  } catch {
    return null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export type ReexecDecision = { action: "reexec"; target: string } | { action: "stay"; reason: string };

export function currentClient(dataDir: string): string | null {
  const target = join(runtimeRootOf(dataDir), "current", "dist", `${CLIENT_NAME}.js`);
  if (!existsSync(target)) return null;
  try {
    return realpathSync(target);
  } catch {
    return null;
  }
}

export function reexecDecision(current: string | null, own: string, cameFrom: string | undefined): ReexecDecision {
  if (current === null) return { action: "stay", reason: "no installed runtime holds a newer client" };
  if (current === own) return { action: "stay", reason: "the installed runtime's client is this one, so restarting would not help" };
  if (cameFrom !== undefined && current === cameFrom) return { action: "stay", reason: "the installed client is the one this skep restarted from, so going back would loop" };
  return { action: "reexec", target: current };
}

export function ownPath(argv1: string | undefined = process.argv[1]): string {
  try {
    return realpathSync(argv1 ?? "");
  } catch {
    return argv1 ?? "";
  }
}

export function runReexec(target: string, argv: readonly string[], own: string, carryFile: string): number {
  const result = spawnSync(process.execPath, [target, ...argv], { stdio: "inherit", env: { ...process.env, [REEXEC_ENV]: own, [CARRY_ENV]: carryFile } });
  const dir = ownCarryDir(carryFile);
  if (dir !== null) rmSync(dir, { recursive: true, force: true });
  return result.status ?? 1;
}
