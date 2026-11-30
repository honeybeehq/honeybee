import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLIENT_NAME } from "./name.ts";

export function editorCommand(env: Record<string, string | undefined> = process.env): string {
  return env.VISUAL?.trim() || env.EDITOR?.trim() || "vi";
}

export function editInEditor(text: string, suspend: <T>(fn: () => T) => T, env: Record<string, string | undefined> = process.env): string | null {
  const dir = mkdtempSync(join(tmpdir(), `${CLIENT_NAME}-`));
  const file = join(dir, "message.md");
  try {
    writeFileSync(file, text, { mode: 0o600 });
    const result = suspend(() => spawnSync("/bin/sh", ["-c", `${editorCommand(env)} "$1"`, "sh", file], { stdio: "inherit" }));
    if (result.status !== 0) return null;
    return readFileSync(file, "utf8").replace(/\n+$/, "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
