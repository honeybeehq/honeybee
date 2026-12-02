import type { GrokMcpServerStdio } from "./grok.ts";

export type AgyMcpServerEntry =
  | { command: string; args: string[]; env?: Record<string, string> }
  | { type: "http"; url: string; headers?: Record<string, string> };

export interface AgyMcpServers {
  servers: Record<string, AgyMcpServerEntry>;
  refused: Array<{ name: string; reason: string }>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function strings(value: unknown): Record<string, string> {
  return isRecord(value) ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string")) : {};
}

function httpUrl(value: string): boolean {
  try {
    const target = new URL(value);
    return (target.protocol === "http:" || target.protocol === "https:") && !target.username && !target.password;
  } catch {
    return false;
  }
}

export function agyStdioMcpServer(server: GrokMcpServerStdio): AgyMcpServerEntry {
  const env = Object.fromEntries(server.env.map((entry) => [entry.name, entry.value]));
  return { command: server.command, args: [...server.args], ...(Object.keys(env).length > 0 ? { env } : {}) };
}

export function agyMcpConfigServers(text: string, env: Readonly<Record<string, string | undefined>> = {}): AgyMcpServers {
  const out: AgyMcpServers = { servers: {}, refused: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    out.refused.push({ name: "*", reason: "unreadable JSON" });
    return out;
  }
  const listed = isRecord(parsed) ? parsed.mcpServers : undefined;
  if (!isRecord(listed)) return out;
  const expand = (value: string): string => value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/gu, (_whole, name: string) => env[name] ?? "");
  for (const [name, raw] of Object.entries(listed)) {
    const entry = isRecord(raw) ? raw : {};
    const type = typeof entry.type === "string" ? entry.type : typeof entry.url === "string" ? "http" : "stdio";
    if (type === "sse") out.refused.push({ name, reason: "sse transport is not supported for agy; use http" });
    else if (type === "http" && typeof entry.url === "string" && !httpUrl(entry.url)) out.refused.push({ name, reason: "the url is not an http or https URL without credentials" });
    else if (type === "http" && typeof entry.url === "string") {
      const headers = Object.fromEntries(Object.entries(strings(entry.headers)).map(([header, value]) => [header, expand(value)]));
      out.servers[name] = { type: "http", url: entry.url, ...(Object.keys(headers).length > 0 ? { headers } : {}) };
    } else if (type === "stdio" && typeof entry.command === "string" && entry.command.length > 0) {
      const args = Array.isArray(entry.args) ? entry.args.filter((arg): arg is string => typeof arg === "string") : [];
      const vars = strings(entry.env);
      out.servers[name] = { command: entry.command, args, ...(Object.keys(vars).length > 0 ? { env: vars } : {}) };
    } else out.refused.push({ name, reason: `unsupported entry (type ${type})` });
  }
  return out;
}

export function agyMcpConfigDocument(accountText: string | null, servers: Readonly<Record<string, AgyMcpServerEntry>>): string {
  let account: Record<string, unknown> = {};
  if (accountText !== null && accountText.trim().length > 0) {
    try {
      const parsed: unknown = JSON.parse(accountText);
      if (isRecord(parsed)) account = parsed;
    } catch {
      account = {};
    }
  }
  const own = isRecord(account.mcpServers) ? account.mcpServers : {};
  return `${JSON.stringify({ ...account, mcpServers: { ...own, ...servers } }, null, 2)}\n`;
}
