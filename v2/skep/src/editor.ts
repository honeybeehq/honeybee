import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLIENT_NAME } from "./name.ts";

const liveFolders = new Set<string>();

export function removeEditorFiles(): void {
  for (const folder of liveFolders) rmSync(folder, { recursive: true, force: true });
  liveFolders.clear();
}

process.on("exit", removeEditorFiles);

export function editorCommand(env: Record<string, string | undefined> = process.env): string {
  return env.VISUAL?.trim() || env.EDITOR?.trim() || "vi";
}

export interface Suspendable {
  leave(): void;
  enter(): void;
}

export async function editInEditor(text: string, screen: Suspendable, env: Record<string, string | undefined> = process.env): Promise<string | null> {
  const folder = mkdtempSync(join(tmpdir(), `${CLIENT_NAME}-edit-`));
  liveFolders.add(folder);
  const file = join(folder, "message.md");
  try {
    writeFileSync(file, text, { mode: 0o600 });
    screen.leave();
    let status: number | null;
    try {
      status = await new Promise<number | null>((resolve) => {
        const child = spawn("/bin/sh", ["-c", `${editorCommand(env)} "$1"`, "sh", file], { stdio: "inherit", env });
        child.on("exit", (code) => resolve(code));
        child.on("error", () => resolve(null));
      });
    } finally {
      screen.enter();
    }
    if (status !== 0) return null;
    return readFileSync(file, "utf8").replace(/\n+$/, "");
  } finally {
    rmSync(folder, { recursive: true, force: true });
    liveFolders.delete(folder);
  }
}
