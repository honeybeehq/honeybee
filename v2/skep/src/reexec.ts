import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Carry } from "./app.ts";
import { runtimeRootOf } from "../../daemon/src/handoverMarker.ts";
import { CLIENT_NAME } from "./name.ts";

export const REEXEC_ENV = `${CLIENT_NAME.toUpperCase()}_REEXEC`;
export const CARRY_ENV = `${CLIENT_NAME.toUpperCase()}_CARRY`;

export function putCarry(carry: Carry): string {
  const dir = mkdtempSync(join(tmpdir(), `${CLIENT_NAME}-carry-`));
  const file = join(dir, "carry.json");
  writeFileSync(file, JSON.stringify(carry), { mode: 0o600 });
  return file;
}

export function takeCarry(env: Record<string, string | undefined>): Carry | null {
  const file = env[CARRY_ENV];
  if (!file) return null;
  try {
    const carry = JSON.parse(readFileSync(file, "utf8")) as Carry;
    return carry && typeof carry === "object" && Array.isArray(carry.unconfirmed) ? carry : null;
  } catch {
    return null;
  } finally {
    rmSync(dirname(file), { recursive: true, force: true });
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

export function reexecDecision(current: string | null, own: string, guard: string | undefined): ReexecDecision {
  if (guard !== undefined && guard !== "") return { action: "stay", reason: `already restarted once from ${guard}` };
  if (current === null) return { action: "stay", reason: "no installed runtime holds a newer client" };
  if (current === own) return { action: "stay", reason: "the installed runtime's client is this one" };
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
  rmSync(dirname(carryFile), { recursive: true, force: true });
  return result.status ?? 1;
}
