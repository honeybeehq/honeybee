import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { agyAcpAdapter, agySpawnPlan } from "../src/agy.ts";
import { AGY_MCP_HTTP_BRIDGE_SCRIPT, agyMcpConfigServers, sanitizeGeminiToolSchema } from "../src/agyMcpSchema.ts";

const TOKEN = "Bearer secret-token-7f3a91";
const foundationImport = JSON.parse(readFileSync(new URL("./fixtures/agy-mcp-foundation-import.json", import.meta.url), "utf8")) as { name: string; inputSchema: Record<string, unknown> };

interface Seen { method: string; headers: IncomingMessage["headers"]; body: Record<string, unknown> | null }

async function kernel(reply: "json" | "sse"): Promise<{ url: string; seen: Seen[]; close: () => Promise<void> }> {
  const seen: Seen[] = [];
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => { raw += chunk; });
    request.on("end", () => {
      const body = raw ? JSON.parse(raw) as Record<string, unknown> : null;
      seen.push({ method: request.method ?? "", headers: request.headers, body });
      if (request.headers.authorization !== TOKEN) { response.writeHead(401).end(); return; }
      if (request.method === "DELETE") { response.writeHead(200).end(); return; }
      if (body?.method === "initialize") response.setHeader("mcp-session-id", "session-42");
      else if (request.headers["mcp-session-id"] !== "session-42") { response.writeHead(400).end(); return; }
      if (body && !("id" in body)) { response.writeHead(202).end(); return; }
      const result = body?.method === "initialize"
        ? { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "kernel", version: "0" } }
        : body?.method === "tools/list"
          ? { tools: [{ name: "bees_self", description: "who am I", inputSchema: { type: "object", $schema: "x", properties: {} } }, foundationImport] }
          : body?.method === "boom" ? null : { content: [{ type: "text", text: "self" }] };
      if (result === null) { response.writeHead(500).end(); return; }
      const message = { jsonrpc: "2.0", id: body!.id, result };
      if (reply === "json") {
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(message));
      } else {
        response.writeHead(200, { "content-type": "text/event-stream" });
        const text = `event: message\ndata: ${JSON.stringify(message)}\n\n`;
        const cut = Math.floor(text.length / 2);
        response.write(text.slice(0, cut));
        setTimeout(() => response.end(text.slice(cut)), 15);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/mcp`, seen, close: () => new Promise((resolve) => server.close(() => resolve())) };
}

function configFile(url: string): { path: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "agy-mcp-bridge-"));
  const path = join(dir, "mcp.json");
  process.env.AGY_BRIDGE_TEST_TOKEN = TOKEN.slice("Bearer ".length);
  writeFileSync(path, JSON.stringify({ mcpServers: { "apiary-kernel": { type: "http", url, headers: { Authorization: "Bearer ${AGY_BRIDGE_TEST_TOKEN}" } } } }));
  return { path, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

async function bridgeRun(path: string, lines: Array<Record<string, unknown>>): Promise<{ out: Array<Record<string, unknown>>; stderr: string; code: number | null }> {
  const servers = agyMcpConfigServers(path, readFileSync(path, "utf8"));
  const server = servers.bridged[0]!;
  const child = spawn(server.command, server.args, { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...Object.fromEntries(server.env.map((entry) => [entry.name, entry.value])) } });
  let out = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => { out += chunk; });
  child.stderr.on("data", (chunk: string) => { stderr += chunk; });
  const expected = lines.filter((line) => "id" in line).length;
  for (const line of lines) {
    child.stdin.write(`${JSON.stringify(line)}\n`);
    const want = lines.slice(0, lines.indexOf(line) + 1).filter((row) => "id" in row).length;
    while (out.split("\n").filter(Boolean).length < want) await new Promise((resolve) => setTimeout(resolve, 5));
  }
  while (out.split("\n").filter(Boolean).length < expected) await new Promise((resolve) => setTimeout(resolve, 5));
  child.stdin.end();
  const code = await new Promise<number | null>((resolve) => child.on("exit", resolve));
  return { out: out.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>), stderr, code };
}

const conversation = [
  { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "agy", version: "0" } } },
  { jsonrpc: "2.0", method: "notifications/initialized" },
  { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
  { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "bees_self", arguments: {} } },
  { jsonrpc: "2.0", id: 4, method: "boom", params: {} },
];

for (const reply of ["json", "sse"] as const) {
  test(`agy MCP http bridge (${reply} replies): the session id is carried, tools/list is sanitised, calls pass, an HTTP error answers the request, and the session is closed`, async () => {
    const remote = await kernel(reply);
    const config = configFile(remote.url);
    try {
      const { out, code } = await bridgeRun(config.path, conversation);
      const byId = new Map(out.map((row) => [row.id, row]));
      assert.equal((byId.get(1)!.result as { protocolVersion: string }).protocolVersion, "2025-06-18");
      const tools = (byId.get(2)!.result as { tools: Array<{ name: string; inputSchema: unknown }> }).tools;
      assert.deepEqual(tools.map((tool) => tool.inputSchema), [{ type: "object", properties: {} }, sanitizeGeminiToolSchema(foundationImport.inputSchema)]);
      assert.deepEqual(byId.get(3)!.result, { content: [{ type: "text", text: "self" }] });
      assert.equal((byId.get(4)!.error as { message: string }).message, "agy MCP http bridge: HTTP 500");
      assert.equal(code, 0);
      const posts = remote.seen.filter((row) => row.method === "POST");
      assert.equal(posts.length, 5);
      assert.ok(posts.every((row) => row.headers.authorization === TOKEN), "every request carries the configured header, ${VAR} expanded");
      assert.deepEqual(posts.slice(1).map((row) => row.headers["mcp-session-id"]), ["session-42", "session-42", "session-42", "session-42"]);
      assert.deepEqual(posts.slice(1).map((row) => row.headers["mcp-protocol-version"]), ["2025-06-18", "2025-06-18", "2025-06-18", "2025-06-18"]);
      assert.equal(remote.seen.at(-1)!.method, "DELETE");
      assert.equal(remote.seen.at(-1)!.headers["mcp-session-id"], "session-42");
    } finally {
      config.cleanup();
      await remote.close();
    }
  });
}

test("agy MCP config: the token reaches neither argv, the server env, the ACP session/new line nor the bridge's stderr", async () => {
  const remote = await kernel("json");
  const config = configFile(remote.url);
  try {
    writeFileSync(config.path, JSON.stringify({ mcpServers: { "apiary-kernel": { type: "http", url: remote.url, headers: { Authorization: TOKEN } } } }));
    const servers = agyMcpConfigServers(config.path, readFileSync(config.path, "utf8"));
    assert.deepEqual(servers.bridged.map((server) => [server.name, server.args.slice(2)]), [["apiary-kernel", ["--", config.path, "apiary-kernel"]]]);
    assert.equal(servers.bridged[0]!.args[1], AGY_MCP_HTTP_BRIDGE_SCRIPT);
    const adapter = agyAcpAdapter({ cwd: "/work", allowPermissions: false, bridgedMcpServers: servers.bridged });
    const signals = adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { authMethods: [] } }));
    const sessionNew = signals.flatMap((signal) => signal.kind === "respond" ? signal.lines : []).find((line) => line.includes("session/new"))!;
    for (const surface of [JSON.stringify(servers), sessionNew]) assert.equal(surface.includes("secret-token-7f3a91"), false);
    const { stderr } = await bridgeRun(config.path, conversation);
    assert.equal(stderr.includes("secret-token-7f3a91"), false);
  } finally {
    config.cleanup();
    await remote.close();
  }
});

test("agy MCP config: stdio entries go behind the schema filter, sse and broken entries are refused, and --mcp-config is lifted out of agy's argv", () => {
  const text = JSON.stringify({ mcpServers: {
    local: { command: "/usr/local/bin/foundation", args: ["mcp"], env: { A: "1", B: 2 } },
    remote: { url: "http://127.0.0.1:1/mcp" },
    stream: { type: "sse", url: "http://127.0.0.1:1/sse" },
    broken: { type: "stdio" },
  } });
  const servers = agyMcpConfigServers("/cfg/mcp.json", text);
  assert.deepEqual(servers.filtered, [{ name: "local", command: "/usr/local/bin/foundation", args: ["mcp"], env: [{ name: "A", value: "1" }] }]);
  assert.deepEqual(servers.bridged.map((server) => server.name), ["remote"]);
  assert.deepEqual(servers.refused, [{ name: "stream", reason: "sse transport is not supported for agy; use http" }, { name: "broken", reason: "unsupported entry (type stdio)" }]);
  assert.deepEqual(agyMcpConfigServers("/cfg/mcp.json", "{not json").refused, [{ name: "*", reason: "unreadable JSON" }]);
  assert.deepEqual(agySpawnPlan(["acp", "--mcp-config", "/a.json", "--mcp-config=/b.json", "--model", "m"]), { argv: ["acp"], model: "m", allowPermissions: false, mcpConfigFiles: ["/a.json", "/b.json"] });
});
