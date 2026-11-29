import { readFileSync } from "node:fs";

const MAX_CONFIG_BYTES = 1024 * 1024;

function serversOf(raw: string): string[][] {
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return []; }
  const servers = (parsed as { mcpServers?: unknown } | null)?.mcpServers;
  if (!servers || typeof servers !== "object") return [];
  const commands: string[][] = [];
  for (const server of Object.values(servers as Record<string, unknown>)) {
    const entry = server as { command?: unknown; args?: unknown } | null;
    if (typeof entry?.command !== "string" || entry.command.length === 0) continue;
    const args = Array.isArray(entry.args) ? entry.args.filter((arg): arg is string => typeof arg === "string") : [];
    commands.push([entry.command, ...args]);
  }
  return commands;
}

function configText(value: string): string {
  if (value.trimStart().startsWith("{")) return value;
  try {
    const text = readFileSync(value, "utf8");
    return text.length > MAX_CONFIG_BYTES ? "" : text;
  } catch {
    return "";
  }
}

export function mcpHelperCommands(args: readonly string[] | null | undefined): string[][] {
  if (!args) return [];
  const commands: string[][] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    const inline = arg.startsWith("--mcp-config=") ? arg.slice("--mcp-config=".length) : null;
    if (inline !== null) { commands.push(...serversOf(configText(inline))); continue; }
    if (arg !== "--mcp-config") continue;
    for (let j = i + 1; j < args.length && !args[j]!.startsWith("-"); j++) commands.push(...serversOf(configText(args[j]!)));
  }
  return commands;
}
