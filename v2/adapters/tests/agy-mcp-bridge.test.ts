import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { agyAcpAdapter, agySpawnPlan } from "../src/agy.ts";
import { AGY_DIRECT_MARK, AGY_MARKED_DIRECT_BYTES, AGY_MCP_HTTP_BRIDGE_SCRIPT, AGY_UNMARKED_DIRECT_BYTES, agyMcpConfigServers, agyToolExposure, sanitizeGeminiToolSchema } from "../src/agyMcpSchema.ts";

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
          ? { tools: [{ name: "bees_self", description: "who am I", inputSchema: { type: "object", $schema: "x", properties: {} }, _meta: { "honeybee/direct": true } }, { ...foundationImport, _meta: { "honeybee/direct": true } }] }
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

async function bridgeRun(path: string, lines: Array<Record<string, unknown>>, extraEnv: Record<string, string> = {}): Promise<{ out: Array<Record<string, unknown>>; stderr: string; code: number | null }> {
  const server = bridgeFor(path, "apiary-kernel");
  const child = spawn(server.command, server.args, { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...extraEnv, ...Object.fromEntries(server.env.map((entry) => [entry.name, entry.value])) } });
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

function bridgeFor(path: string, name: string) {
  const bridge = agyMcpConfigServers(path, JSON.stringify({ mcpServers: { [name]: { type: "http", url: "http://127.0.0.1:1/mcp" } } })).bridged[0]!;
  return { ...bridge, args: [...bridge.args.slice(0, -2), path, name] };
}

async function runRaw(path: string, input: string, extraEnv: Record<string, string> = {}): Promise<{ out: string; stderr: string; code: number | null; ms: number }> {
  const server = bridgeFor(path, "apiary-kernel");
  const started = performance.now();
  const child = spawn(server.command, server.args, { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...extraEnv } });
  let out = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => { out += chunk; });
  child.stderr.on("data", (chunk: string) => { stderr += chunk; });
  child.stdin.end(input);
  const code = await new Promise<number | null>((resolve) => child.on("exit", resolve));
  return { out, stderr, code, ms: performance.now() - started };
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

test("agy MCP bridge leak paths: a malformed config, an HTTP 401, a refused connection and a bad url never echo the token", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agy-mcp-leak-"));
  const secret = "leaky-secret-0d15ea5e";
  try {
    const broken = join(dir, "broken.json");
    writeFileSync(broken, `{"mcpServers":{"apiary-kernel":{"type":"http","url":"http://127.0.0.1:1/mcp","headers":{"Authorization":"Bearer ${secret}"}}}`);
    const unreadable = await runRaw(broken, "");
    assert.equal(unreadable.code, 2);
    assert.match(unreadable.stderr, /is not valid JSON/);

    const remote = await kernel("json");
    const wrong = join(dir, "wrong.json");
    writeFileSync(wrong, JSON.stringify({ mcpServers: { "apiary-kernel": { type: "http", url: remote.url, headers: { Authorization: `Bearer ${secret}` } } } }));
    const denied = await runRaw(wrong, `${JSON.stringify(conversation[0])}\n`);
    await remote.close();
    assert.match(denied.out, /HTTP 401/);

    const gone = createServer();
    await new Promise<void>((resolve) => gone.listen(0, "127.0.0.1", resolve));
    const gonePort = (gone.address() as AddressInfo).port;
    await new Promise<void>((resolve) => gone.close(() => resolve()));
    const closed = join(dir, "closed.json");
    writeFileSync(closed, JSON.stringify({ mcpServers: { "apiary-kernel": { type: "http", url: `http://127.0.0.1:${gonePort}/mcp`, headers: { Authorization: `Bearer ${secret}` } } } }));
    const refused = await runRaw(closed, `${JSON.stringify(conversation[0])}\n`);
    assert.match(refused.out, /request failed \(ECONNREFUSED\)/);

    const credentialed = join(dir, "credentialed.json");
    writeFileSync(credentialed, JSON.stringify({ mcpServers: { "apiary-kernel": { type: "http", url: `http://user:${secret}@127.0.0.1:1/mcp` } } }));
    const badUrl = await runRaw(credentialed, "");
    assert.equal(badUrl.code, 2);

    for (const run of [unreadable, denied, refused, badUrl]) {
      assert.equal(run.stderr.includes(secret), false, run.stderr);
      assert.equal(run.out.includes(secret), false, run.out);
    }
    const server = bridgeFor(closed, "apiary-kernel");
    assert.equal(JSON.stringify(server).includes(secret), false, "argv and env of the bridge");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("agy MCP bridge: only loopback http URLs are bridged, both when the config is read and inside the bridge", async () => {
  const urls = ["https://127.0.0.1:7413/mcp", "http://example.com/mcp", "http://10.0.0.5:7413/mcp", "http://user:pw@127.0.0.1:7413/mcp", "file:///etc/passwd", "not a url"];
  const config = JSON.stringify({ mcpServers: Object.fromEntries(urls.map((url, index) => [`s${index}`, { type: "http", url }])) });
  const servers = agyMcpConfigServers("/cfg.json", config);
  assert.deepEqual(servers.bridged, []);
  assert.deepEqual(servers.refused.map((row) => row.reason), urls.map(() => "only loopback http URLs are bridged"));
  assert.deepEqual(agyMcpConfigServers("/cfg.json", JSON.stringify({ mcpServers: { a: { type: "http", url: "http://127.0.0.1:7413/mcp" }, b: { type: "http", url: "http://localhost:1/x" }, c: { type: "http", url: "http://[::1]:1/x" } } })).bridged.map((row) => row.name), ["a", "b", "c"]);
  const dir = mkdtempSync(join(tmpdir(), "agy-mcp-remote-"));
  try {
    const remoteConfig = join(dir, "remote.json");
    writeFileSync(remoteConfig, JSON.stringify({ mcpServers: { "apiary-kernel": { type: "http", url: "http://example.com/mcp" } } }));
    const run = await runRaw(remoteConfig, `${JSON.stringify(conversation[0])}\n`);
    assert.equal(run.code, 2);
    assert.match(run.stderr, /only loopback http URLs are bridged/);
    assert.equal(run.out, "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("agy MCP bridge: it runs on the daemon's own node", () => {
  const server = agyMcpConfigServers("/cfg.json", JSON.stringify({ mcpServers: { k: { type: "http", url: "http://127.0.0.1:1/mcp" } } })).bridged[0]!;
  assert.equal(server.command, process.execPath);
  assert.deepEqual(server.args.slice(0, 1), ["-e"]);
});

test("agy MCP bridge: a slow server, a server that is gone, a stream that ends without the answer and a dropped connection all answer agy with JSON-RPC errors, without hanging", async () => {
  const seen: string[] = [];
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = "";
    request.on("data", (chunk) => { raw += chunk; });
    request.on("end", () => {
      const method = raw ? (JSON.parse(raw) as { method: string }).method : request.method ?? "";
      seen.push(method);
      if (method === "slow") setTimeout(() => response.writeHead(200, { "content-type": "application/json" }).end("{}"), 3_000);
      else if (method === "empty-stream") response.writeHead(200, { "content-type": "text/event-stream" }).end(": nothing\n\n");
      else if (method === "drop") request.socket.destroy();
      else response.writeHead(200).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const dir = mkdtempSync(join(tmpdir(), "agy-mcp-slow-"));
  try {
    const path = join(dir, "mcp.json");
    writeFileSync(path, JSON.stringify({ mcpServers: { "apiary-kernel": { type: "http", url: `http://127.0.0.1:${port}/mcp` } } }));
    const lines = ["slow", "empty-stream", "drop"].map((method, index) => JSON.stringify({ jsonrpc: "2.0", id: index + 1, method }));
    const run = await runRaw(path, `${lines.join("\n")}\n`, { HIVE_AGY_MCP_BRIDGE_TIMEOUT_MS: "300" });
    const answers = new Map(run.out.trim().split("\n").map((line) => JSON.parse(line) as { id: number; error: { message: string } }).map((row) => [row.id, row.error.message]));
    assert.deepEqual(answers, new Map([
      [1, "agy MCP http bridge: no answer within 300 ms"],
      [2, "agy MCP http bridge: the server ended its reply without answering this request"],
      [3, "agy MCP http bridge: request failed (UND_ERR_SOCKET)"],
    ]));
    assert.equal(run.code, 0);
    assert.ok(run.ms < 2_500, `answered and exited in ${run.ms.toFixed(0)} ms, before the slow server replied`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("agy MCP http bridge: the script still runs after the release build bundles this module", async () => {
  const { build } = await import("esbuild");
  const { pathToFileURL, fileURLToPath } = await import("node:url");
  const remote = await kernel("sse");
  const config = configFile(remote.url);
  const dir = mkdtempSync(join(tmpdir(), "agy-mcp-bridge-bundle-"));
  try {
    const outfile = join(dir, "bundle.mjs");
    await build({ entryPoints: [fileURLToPath(new URL("../src/agyMcpSchema.ts", import.meta.url))], outfile, bundle: true, platform: "node", format: "esm", target: "node22", minify: false, logLevel: "silent" });
    const bundled = await import(pathToFileURL(outfile).href) as { AGY_MCP_HTTP_BRIDGE_SCRIPT: string };
    assert.notEqual(bundled.AGY_MCP_HTTP_BRIDGE_SCRIPT, AGY_MCP_HTTP_BRIDGE_SCRIPT, "the bundle really rewrote the source");
    const child = spawn(process.execPath, ["-e", bundled.AGY_MCP_HTTP_BRIDGE_SCRIPT, "--", config.path, "apiary-kernel"], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => { out += chunk; });
    child.stderr.on("data", (chunk: string) => { stderr += chunk; });
    for (const line of conversation.slice(0, 3)) {
      child.stdin.write(`${JSON.stringify(line)}\n`);
      const want = conversation.slice(0, conversation.indexOf(line) + 1).filter((row) => "id" in row).length;
      const deadline = Date.now() + 10_000;
      while (out.split("\n").filter(Boolean).length < want && child.exitCode === null && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 5));
    }
    child.stdin.end();
    await new Promise((resolve) => child.on("exit", resolve));
    assert.equal(stderr, "");
    const list = out.trim().split("\n").map((line) => JSON.parse(line) as { id: number; result: { tools?: Array<{ inputSchema: unknown }> } }).find((row) => row.id === 2)!;
    assert.deepEqual(list.result.tools!.map((tool) => tool.inputSchema), [{ type: "object", properties: {} }, sanitizeGeminiToolSchema(foundationImport.inputSchema)]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    config.cleanup();
    await remote.close();
  }
});

interface StatefulKernel {
  url: string;
  posts: Array<{ method: string; session: string | undefined; auth: string | undefined; body: Record<string, unknown> | null }>;
  restart: () => void;
  forgetEverySession: (on: boolean) => void;
  acceptToken: (token: string) => void;
  close: () => Promise<void>;
}

async function statefulKernel(token: string): Promise<StatefulKernel> {
  let accepted = token;
  let sessions = new Set<string>();
  let counter = 0;
  let amnesia = false;
  const posts: StatefulKernel["posts"] = [];
  const parked = new Map<string, ServerResponse>();
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => { raw += chunk; });
    request.on("end", () => {
      const body = raw ? JSON.parse(raw) as Record<string, unknown> : null;
      const session = request.headers["mcp-session-id"] as string | undefined;
      posts.push({ method: String(body?.method ?? (body ? "response" : request.method)), session, auth: request.headers.authorization, body });
      if (request.headers.authorization !== `Bearer ${accepted}`) { response.writeHead(401).end(); return; }
      if (request.method === "DELETE") { response.writeHead(200).end(); return; }
      if (body?.method === "initialize") {
        const id = `s-${++counter}`;
        sessions.add(id);
        response.writeHead(200, { "content-type": "application/json", "mcp-session-id": id }).end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "kernel", version: String(counter) } } }));
        return;
      }
      if (amnesia || !session || !sessions.has(session)) { response.writeHead(404).end(); return; }
      if (body && !("method" in body) && "id" in body) {
        const waiter = parked.get(String(body.id));
        parked.delete(String(body.id));
        response.writeHead(202).end();
        waiter?.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: 77, result: { content: [{ type: "text", text: `client said ${JSON.stringify(body.result)}` }] } })}\n\n`);
        return;
      }
      if (body && !("id" in body)) { response.writeHead(202).end(); return; }
      const name = (body?.params as { name?: string } | undefined)?.name;
      if (name === "never") return;
      if (name === "ask_client") {
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: "srv-1", method: "roots/list", params: {} })}\n\n`);
        parked.set("srv-1", response);
        return;
      }
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: body!.id, result: { content: [{ type: "text", text: `ok via ${session}` }] } }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    posts,
    restart: () => { sessions = new Set(); },
    forgetEverySession: (on) => { amnesia = on; },
    acceptToken: (next) => { accepted = next; },
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}

function liveBridge(path: string) {
  const server = bridgeFor(path, "apiary-kernel");
  const child = spawn(server.command, server.args, { stdio: ["pipe", "pipe", "pipe"] });
  const rows: Array<Record<string, unknown>> = [];
  let buffer = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => { stderr += chunk; });
  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) { rows.push(JSON.parse(buffer.slice(0, index))); buffer = buffer.slice(index + 1); }
  });
  const send = (message: Record<string, unknown>) => child.stdin.write(`${JSON.stringify(message)}\n`);
  const waitFor = async (predicate: (row: Record<string, unknown>) => boolean, label: string): Promise<Record<string, unknown>> => {
    const deadline = Date.now() + 10_000;
    for (;;) {
      const found = rows.find(predicate);
      if (found) return found;
      if (Date.now() > deadline || child.exitCode !== null) throw new Error(`timed out waiting for ${label}; got ${JSON.stringify(rows)} ${stderr}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  };
  const call = async (id: number, name: string) => {
    send({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: {} } });
    return waitFor((row) => row.id === id, `answer ${id}`);
  };
  const end = async (): Promise<{ code: number | null; ms: number }> => {
    const started = performance.now();
    child.stdin.end();
    const code = await new Promise<number | null>((resolve) => child.exitCode !== null ? resolve(child.exitCode) : child.on("exit", resolve));
    return { code, ms: performance.now() - started };
  };
  const open = async () => {
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "agy", version: "0" } } });
    await waitFor((row) => row.id === 1, "initialize");
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
  };
  return { send, waitFor, call, end, open, rows, stderr: () => stderr };
}

function writeKernelConfig(dir: string, url: string, token: string): string {
  const path = join(dir, "mcp.json");
  writeFileSync(path, JSON.stringify({ mcpServers: { "apiary-kernel": { type: "http", url, headers: { Authorization: `Bearer ${token}` } } } }));
  return path;
}

test("agy MCP http bridge: after a kernel restart forgets the session (HTTP 404) it replays initialize and initialized and retries the call once; a second 404 is a stated error", async () => {
  const kernel = await statefulKernel("tok-aaaaaaaa");
  const dir = mkdtempSync(join(tmpdir(), "agy-mcp-restart-"));
  try {
    const bridge = liveBridge(writeKernelConfig(dir, kernel.url, "tok-aaaaaaaa"));
    await bridge.open();
    assert.deepEqual((await bridge.call(2, "bees_self")).result, { content: [{ type: "text", text: "ok via s-1" }] });
    kernel.restart();
    assert.deepEqual((await bridge.call(3, "bees_self")).result, { content: [{ type: "text", text: "ok via s-2" }] }, "the call went through on the new session");
    const inits = kernel.posts.filter((post) => post.method === "initialize");
    assert.equal(inits.length, 2);
    assert.deepEqual(inits[1]!.body, inits[0]!.body, "the client's own initialize is replayed");
    assert.equal(kernel.posts.filter((post) => post.method === "notifications/initialized").length, 2);
    assert.deepEqual(bridge.rows.map((row) => row.id), [1, 2, 3], "agy never sees the replayed initialize's answer");
    kernel.forgetEverySession(true);
    assert.equal(((await bridge.call(4, "bees_self")).error as { message: string }).message, "agy MCP http bridge: the MCP server answered HTTP 404 again after a new session was started");
    await bridge.end();
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await kernel.close();
  }
});

test("agy MCP http bridge: a rotated token (HTTP 401) is picked up by re-reading the config file and the call retried once; a token still refused is a stated error", async () => {
  const kernel = await statefulKernel("tok-first-1111");
  const dir = mkdtempSync(join(tmpdir(), "agy-mcp-rotate-"));
  try {
    const path = writeKernelConfig(dir, kernel.url, "tok-first-1111");
    const bridge = liveBridge(path);
    await bridge.open();
    assert.ok((await bridge.call(2, "bees_self")).result);
    kernel.acceptToken("tok-second-2222");
    writeKernelConfig(dir, kernel.url, "tok-second-2222");
    assert.deepEqual((await bridge.call(3, "bees_self")).result, { content: [{ type: "text", text: "ok via s-1" }] });
    assert.deepEqual(kernel.posts.filter((post) => post.method === "tools/call").map((post) => post.auth), ["Bearer tok-first-1111", "Bearer tok-first-1111", "Bearer tok-second-2222"]);
    kernel.acceptToken("tok-third-3333");
    assert.equal(((await bridge.call(4, "bees_self")).error as { message: string }).message, "agy MCP http bridge: HTTP 401 again after re-reading the MCP config file");
    await bridge.end();
    for (const secret of ["tok-first-1111", "tok-second-2222", "tok-third-3333"]) {
      assert.equal(bridge.stderr().includes(secret), false);
      assert.equal(JSON.stringify(bridge.rows).includes(secret), false);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await kernel.close();
  }
});

test("agy MCP http bridge: when agy goes away with a call still pending, the bridge exits within a few seconds instead of waiting out the request timeout", async () => {
  const kernel = await statefulKernel("tok-pending-99");
  const dir = mkdtempSync(join(tmpdir(), "agy-mcp-drain-"));
  try {
    const bridge = liveBridge(writeKernelConfig(dir, kernel.url, "tok-pending-99"));
    await bridge.open();
    bridge.send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "never", arguments: {} } });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const { code, ms } = await bridge.end();
    assert.equal(code, 0);
    assert.ok(ms < 5_000, `exited after ${ms.toFixed(0)} ms`);
    assert.equal(kernel.posts.at(-1)!.method, "DELETE", "the session is closed on the way out");
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await kernel.close();
  }
});

test("agy MCP http bridge: a kernel-initiated request reaches agy, agy's response goes back to the kernel, and no error is invented under the kernel's id", async () => {
  const kernel = await statefulKernel("tok-roundtrip-7");
  const dir = mkdtempSync(join(tmpdir(), "agy-mcp-roundtrip-"));
  try {
    const bridge = liveBridge(writeKernelConfig(dir, kernel.url, "tok-roundtrip-7"));
    await bridge.open();
    bridge.send({ jsonrpc: "2.0", id: 77, method: "tools/call", params: { name: "ask_client", arguments: {} } });
    const asked = await bridge.waitFor((row) => row.id === "srv-1", "the kernel's request");
    assert.equal(asked.method, "roots/list");
    bridge.send({ jsonrpc: "2.0", id: "srv-1", result: { roots: [{ uri: "file:///work" }] } });
    const answer = await bridge.waitFor((row) => row.id === 77, "the tool call's answer");
    assert.deepEqual(answer.result, { content: [{ type: "text", text: `client said ${JSON.stringify({ roots: [{ uri: "file:///work" }] })}` }] });
    assert.deepEqual(kernel.posts.find((post) => post.method === "response")?.body, { jsonrpc: "2.0", id: "srv-1", result: { roots: [{ uri: "file:///work" }] } });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(bridge.rows.filter((row) => "error" in row), [], "no bogus error for the kernel's id");
    await bridge.end();
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await kernel.close();
  }
});

test("agy MCP http bridge: only the tools the server marks direct are listed, the rest are found with tool_search and run with tool_call exactly as a direct call would", async () => {
  const wide = (name: string, about: string) => ({ name, description: `${about} `.repeat(60), inputSchema: { type: "object", properties: { prompt: { type: "string" } }, required: ["prompt"] } });
  const listed = [
    { name: "bees_self", description: "who am I", inputSchema: { type: "object", properties: {} }, _meta: { "honeybee/direct": true, other: 1 } },
    wide("bees_spawn", "Start a session."),
    wide("landing_submit", "Hand in a proof."),
  ];
  const calls: Array<Record<string, unknown>> = [];
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => { raw += chunk; });
    request.on("end", () => {
      const body = raw ? JSON.parse(raw) as Record<string, unknown> : null;
      if (request.method !== "POST") { response.writeHead(200).end(); return; }
      if (body?.method === "initialize") response.setHeader("mcp-session-id", "s");
      if (body && !("id" in body)) { response.writeHead(202).end(); return; }
      if (body?.method === "tools/call") calls.push(body.params as Record<string, unknown>);
      const params = body?.params as { name?: string; arguments?: unknown } | undefined;
      const answer = body?.method === "tools/list" ? { result: { tools: listed } }
        : body?.method === "initialize" ? { result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "kernel", version: "0" } } }
          : params?.name === "nope" ? { error: { code: -32602, message: "No plugin serves the tool nope." } }
            : { result: { content: [{ type: "text", text: `ran ${params?.name} ${JSON.stringify(params?.arguments)}` }] } };
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: body!.id, ...answer }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const config = configFile(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
  const call = (id: number, name: string, input: unknown) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: input } });
  try {
    const { out } = await bridgeRun(config.path, [
      conversation[0]!, conversation[1]!, conversation[2]!,
      call(3, "tool_search", { query: "start a session" }),
      call(4, "tool_call", { name: "mcp_apiary-kernel_bees_spawn", arguments: { prompt: "x" } }),
      call(5, "bees_spawn", { prompt: "x" }),
      call(6, "tool_call", { name: "nope", arguments: {} }),
      call(7, "nope", {}),
      call(8, "tool_call", {}),
      call(9, "bees_self", {}),
    ]);
    const byId = new Map(out.map((row) => [row.id, row]));
    const tools = (byId.get(2)!.result as { tools: Array<{ name: string; description: string; _meta?: unknown }> }).tools;
    assert.deepEqual(tools.map((tool) => tool.name), ["bees_self", "tool_search", "tool_call"]);
    assert.deepEqual(tools[0]!._meta, { other: 1 }, "the mark is taken off, other _meta stays");
    assert.match(tools[1]!.description, /other 2 tools.*bees_spawn, landing_submit/u);
    const found = JSON.parse((byId.get(3)!.result as { content: Array<{ text: string }> }).content[0]!.text) as { matches: Array<{ name: string; description: string; inputSchema: unknown }> };
    assert.equal(found.matches[0]!.name, "bees_spawn");
    assert.deepEqual(found.matches[0]!.inputSchema, listed[1]!.inputSchema);
    assert.equal(found.matches[0]!.description, listed[1]!.description);
    assert.deepEqual(byId.get(4)!.result, byId.get(5)!.result, "tool_call answers what the direct call answers");
    assert.deepEqual(byId.get(4)!.result, { content: [{ type: "text", text: "ran bees_spawn {\"prompt\":\"x\"}" }] });
    assert.deepEqual(byId.get(6)!.error, byId.get(7)!.error, "a refusal comes through tool_call unchanged");
    assert.equal((byId.get(8)!.result as { isError?: boolean }).isError, true);
    assert.deepEqual(calls.map((row) => row.name), ["bees_spawn", "bees_spawn", "nope", "nope", "bees_self"], "tool_search and a tool_call with no name never reach the server");
  } finally {
    config.cleanup();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("agy MCP tool exposure: a small unmarked server is untouched, a large one keeps its smallest tools under the ceiling, marked tools over the ceiling are proxied, and a search answer stays under 8,000 bytes", () => {
  const tool = (name: string, bytes: number, marked = false) => ({ name, description: "d".repeat(bytes), inputSchema: { type: "object", properties: {} }, ...(marked ? { _meta: { [AGY_DIRECT_MARK]: true } } : {}) });
  const names = (tools: unknown[]) => tools.map((entry) => (entry as { name: string }).name);
  const small = agyToolExposure(AGY_DIRECT_MARK, AGY_MARKED_DIRECT_BYTES, AGY_UNMARKED_DIRECT_BYTES);
  assert.deepEqual(names(small.list([tool("a", 300), tool("b", 400)])), ["a", "b"]);
  assert.equal(small.answer("tool_search", { query: "a" }), null, "with nothing proxied the names belong to the server");
  const large = agyToolExposure(AGY_DIRECT_MARK, AGY_MARKED_DIRECT_BYTES, AGY_UNMARKED_DIRECT_BYTES);
  assert.deepEqual(names(large.list([tool("big", 3000), tool("tiny", 100), tool("mid", 900), tool("huge", 9000)])), ["tiny", "mid", "tool_search", "tool_call"]);
  const marked = agyToolExposure(AGY_DIRECT_MARK, 1000, AGY_UNMARKED_DIRECT_BYTES);
  assert.deepEqual(names(marked.list([tool("first", 600, true), tool("second", 600, true), tool("third", 200, true), tool("plain", 50)])), ["first", "third", "tool_search", "tool_call"], "marked tools fill the ceiling in the server's order; an unmarked tool is never direct beside marked ones");
  const many = agyToolExposure(AGY_DIRECT_MARK, 0, 0);
  many.list(Array.from({ length: 40 }, (_, index) => tool(`widget_${index}`, 2500)));
  const answer = many.answer("tool_search", { query: "widget" });
  assert.ok(answer !== null && "local" in answer && Buffer.byteLength(answer.local) <= 8000);
  const parsed = JSON.parse((answer as { local: string }).local) as { matches: unknown[]; more: string[] };
  assert.ok(parsed.matches.length >= 2 && parsed.more.length > 0 && parsed.matches.length + parsed.more.length <= 40);
});
