import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { agyAcpAdapter } from "../src/agy.ts";
import { AGY_MCP_SCHEMA_FILTER_SCRIPT, agyMcpServer, sanitizeGeminiToolSchema } from "../src/agyMcpSchema.ts";

const foundationImport = JSON.parse(readFileSync(new URL("./fixtures/agy-mcp-foundation-import.json", import.meta.url), "utf8")) as { name: string; description: string; inputSchema: Record<string, unknown> };

test("agy MCP schema: the foundation_import props array that Gemini rejected gets an items schema; nothing else changes", () => {
  const cleaned = sanitizeGeminiToolSchema(foundationImport.inputSchema);
  const props = (cleaned.properties as Record<string, Record<string, unknown>>).props!;
  assert.deepEqual(props.items, {});
  const { props: _before, ...otherBefore } = foundationImport.inputSchema.properties as Record<string, unknown>;
  const { props: _after, ...otherAfter } = cleaned.properties as Record<string, unknown>;
  assert.deepEqual(otherAfter, otherBefore);
  assert.deepEqual(cleaned.required, ["source", "into"]);
  assert.equal(cleaned.type, "object");
});

test("agy MCP schema: keywords outside Gemini's schema subset are dropped and the rest are converted", () => {
  const cleaned = sanitizeGeminiToolSchema({
    $schema: "http://json-schema.org/draft-07/schema#",
    $id: "urn:x",
    $comment: "c",
    type: "object",
    additionalProperties: false,
    properties: {
      mode: { const: "fast" },
      kind: { oneOf: [{ type: "string", enum: ["a", "b"] }, { type: "integer", format: "int64" }] },
      maybe: { type: ["string", "null"], format: "uri", minLength: 1 },
      either: { type: ["string", "number"] },
      level: { type: "integer", enum: [1, 2, 3], exclusiveMinimum: 0, multipleOf: 1 },
      when: { type: "string", format: "date-time", examples: ["2026-12-01T00:00:00Z"] },
      pair: { type: "array", items: [{ type: "string" }, { type: "number" }], uniqueItems: true },
      bag: { type: "object", patternProperties: { "^x": { type: "string" } }, additionalProperties: { type: "string" } },
      nested: { allOf: [{ type: "object", properties: { a: { type: "string" } }, required: ["a"] }, { properties: { b: { type: "boolean" } }, required: ["b"] }] },
      untyped: { items: { type: "string" } },
      notted: { not: { type: "string" }, if: {}, then: {}, else: {} },
    },
    required: ["mode", "ghost"],
    propertyOrdering: ["mode", "ghost"],
  });
  assert.deepEqual(cleaned, {
    type: "object",
    properties: {
      mode: { enum: ["fast"] },
      kind: { anyOf: [{ type: "string", enum: ["a", "b"] }, { type: "integer", format: "int64" }] },
      maybe: { nullable: true, type: "string", minLength: 1 },
      either: { anyOf: [{ type: "string" }, { type: "number" }] },
      level: { type: "integer" },
      when: { type: "string", format: "date-time" },
      pair: { type: "array", items: { type: "string" } },
      bag: { type: "object" },
      nested: { type: "object", properties: { a: { type: "string" }, b: { type: "boolean" } }, required: ["a", "b"] },
      untyped: { type: "array", items: { type: "string" } },
      notted: {},
    },
    required: ["mode"],
    propertyOrdering: ["mode"],
  });
});

test("agy MCP schema: local $ref/$defs/definitions are inlined, a cycle becomes a plain object, and the defs are dropped", () => {
  const cleaned = sanitizeGeminiToolSchema({
    type: "object",
    $defs: { Tag: { type: "string", description: "a tag" }, Node: { type: "object", description: "tree node", properties: { child: { $ref: "#/$defs/Node" }, tags: { type: "array", items: { $ref: "#/$defs/Tag" } } } } },
    definitions: { Legacy: { type: "number" } },
    properties: {
      tag: { $ref: "#/$defs/Tag", description: "override" },
      tree: { $ref: "#/$defs/Node" },
      legacy: { $ref: "#/definitions/Legacy" },
      remote: { $ref: "https://example.com/schema.json" },
      empty: { type: "array" },
      anyArray: { type: ["array", "null"] },
    },
  });
  assert.deepEqual(cleaned, {
    type: "object",
    properties: {
      tag: { type: "string", description: "override" },
      tree: { type: "object", description: "tree node", properties: { child: { type: "object", description: "tree node" }, tags: { type: "array", items: { type: "string", description: "a tag" } } } },
      legacy: { type: "number" },
      remote: { type: "object" },
      empty: { type: "array", items: {} },
      anyArray: { nullable: true, type: "array", items: {} },
    },
  });
});

test("agy MCP schema: odd input still yields an object schema", () => {
  assert.deepEqual(sanitizeGeminiToolSchema(undefined), { type: "object" });
  assert.deepEqual(sanitizeGeminiToolSchema({}), { type: "object" });
  assert.deepEqual(sanitizeGeminiToolSchema({ type: "object", properties: { x: true } }), { type: "object", properties: { x: {} } });
});

const FAKE_SERVER = `
const tool = JSON.parse(process.env.TOOL);
let buffer = "";
let queue = Promise.resolve();
const later = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf("\\n")) >= 0) {
    const line = buffer.slice(0, index);
    buffer = buffer.slice(index + 1);
    const message = JSON.parse(line);
    if (message.method === "tools/list") {
      const text = JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { tools: [tool] } }) + "\\n";
      const cut = Math.floor(text.length / 3);
      queue = queue.then(async () => {
        process.stdout.write(text.slice(0, cut));
        await later(20);
        process.stdout.write(text.slice(cut, 2 * cut));
        await later(20);
        process.stdout.write(text.slice(2 * cut));
      });
    } else if (message.method === "tools/call") {
      const reply = JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: "echo inputSchema " + JSON.stringify(message.params.arguments) }] } }) + "\\n";
      queue = queue.then(() => { process.stdout.write(reply); });
    }
  }
});
process.stdin.on("end", () => { queue.then(() => process.exit(7)); });
`;

function runFiltered(lines: string[]): Promise<{ out: string; code: number | null }> {
  const server = agyMcpServer({ name: "fake", command: process.execPath, args: ["-e", FAKE_SERVER], env: [{ name: "TOOL", value: JSON.stringify({ ...foundationImport, _meta: { "honeybee/direct": true } }) }] });
  const child = spawn(server.command, server.args, { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, ...Object.fromEntries(server.env.map((entry) => [entry.name, entry.value])) } });
  let out = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => { out += chunk; });
  for (const line of lines) child.stdin.write(`${line}\n`);
  return new Promise((resolve) => {
    const expected = lines.filter((line) => "id" in JSON.parse(line)).length;
    const timer = setInterval(() => {
      if (out.split("\n").filter(Boolean).length >= expected) {
        clearInterval(timer);
        child.stdin.end();
      }
    }, 10);
    child.on("exit", (code) => resolve({ out, code }));
  });
}

test("agy MCP schema wrapper: tools/list is rewritten even when split across writes; tools/call passes byte for byte; the server's stdin EOF and exit code come through", async () => {
  const call = JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "foundation_import", arguments: { props: [{ name: "x" }] } } });
  const { out, code } = await runFiltered([JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }), call]);
  const byId = new Map(out.trim().split("\n").map((line) => [JSON.parse(line).id as number, line]));
  const list = byId.get(2);
  const called = byId.get(3);
  const tools = JSON.parse(list!).result.tools;
  assert.deepEqual(tools[0].inputSchema, sanitizeGeminiToolSchema(foundationImport.inputSchema));
  assert.equal(tools[0].description, foundationImport.description);
  assert.equal(called, JSON.stringify({ jsonrpc: "2.0", id: 3, result: { content: [{ type: "text", text: `echo inputSchema ${JSON.stringify({ props: [{ name: "x" }] })}` }] } }));
  assert.equal(code, 7);
});

test("agy MCP schema wrapper: a missing server command fails with 127 instead of hanging", async () => {
  const server = agyMcpServer({ name: "gone", command: "/nonexistent/mcp-server", args: [], env: [] });
  const child = spawn(server.command, server.args, { stdio: ["pipe", "pipe", "pipe"] });
  const code = await new Promise<number | null>((resolve) => child.on("exit", resolve));
  assert.equal(code, 127);
});

test("agy ACP: every MCP server handed to agy runs behind the schema filter, with its own command, args and env intact", () => {
  const adapter = agyAcpAdapter({ cwd: "/work", allowPermissions: false, mcpServers: [{ name: "foundation", command: "/usr/local/bin/foundation", args: ["mcp", "--flag"], env: [{ name: "A", value: "1" }] }] });
  const signals = adapter.parseLine(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { authMethods: [] } }));
  const lines = signals.flatMap((signal) => signal.kind === "respond" ? signal.lines : []);
  const setup = lines.map((line) => JSON.parse(line) as { method?: string; params: { mcpServers: unknown } }).find((row) => row.method === "session/new")!;
  assert.deepEqual(setup.params.mcpServers, [{ name: "foundation", command: process.execPath, args: ["-e", AGY_MCP_SCHEMA_FILTER_SCRIPT, "--", "/usr/local/bin/foundation", "mcp", "--flag"], env: [{ name: "A", value: "1" }] }]);
});

test("agy MCP schema wrapper: the script still runs after the release build bundles this module", async () => {
  const { build } = await import("esbuild");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { pathToFileURL, fileURLToPath } = await import("node:url");
  const dir = mkdtempSync(join(tmpdir(), "agy-mcp-bundle-"));
  try {
    const outfile = join(dir, "bundle.mjs");
    await build({ entryPoints: [fileURLToPath(new URL("../src/agyMcpSchema.ts", import.meta.url))], outfile, bundle: true, platform: "node", format: "esm", target: "node22", minify: false, logLevel: "silent" });
    const bundled = await import(pathToFileURL(outfile).href) as { AGY_MCP_SCHEMA_FILTER_SCRIPT: string };
    assert.notEqual(bundled.AGY_MCP_SCHEMA_FILTER_SCRIPT, AGY_MCP_SCHEMA_FILTER_SCRIPT, "the bundle really rewrote the source");
    const child = spawn(process.execPath, ["-e", bundled.AGY_MCP_SCHEMA_FILTER_SCRIPT, "--", process.execPath, "-e", FAKE_SERVER], { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, TOOL: JSON.stringify({ ...foundationImport, _meta: { "honeybee/direct": true } }) } });
    let out = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => { out += chunk; });
    child.stderr.on("data", (chunk: string) => { stderr += chunk; });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} })}\n`);
    const deadline = Date.now() + 10_000;
    while (!out.includes("\n") && child.exitCode === null && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
    child.stdin.end();
    await new Promise((resolve) => child.on("exit", resolve));
    assert.equal(stderr, "");
    const tools = (JSON.parse(out.split("\n")[0]!) as { result: { tools: Array<{ inputSchema: unknown }> } }).result.tools;
    assert.deepEqual(tools[0]!.inputSchema, sanitizeGeminiToolSchema(foundationImport.inputSchema));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("agy MCP schema wrapper: a stdio server too large to list whole keeps its smallest tools direct, and tool_call reaches the server as the real call", async () => {
  const big = { name: "foundation_import", description: foundationImport.description, inputSchema: foundationImport.inputSchema };
  const child = spawn(process.execPath, ["-e", AGY_MCP_SCHEMA_FILTER_SCRIPT, "--", process.execPath, "-e", FAKE_SERVER], { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, TOOL: JSON.stringify(big) } });
  let out = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => { out += chunk; });
  const rows = () => out.split("\n").filter(Boolean).map((line) => JSON.parse(line) as { id: number; result: { tools?: Array<{ name: string }>; content?: Array<{ text: string }> } });
  const until = async (count: number) => { const deadline = Date.now() + 10_000; while (rows().length < count && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10)); };
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} })}\n`);
  await until(1);
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "tool_search", arguments: { query: "foundation_import" } } })}\n`);
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "tool_call", arguments: { name: "foundation_import", arguments: { into: "a" } } } })}\n`);
  await until(3);
  child.stdin.end();
  const code = await new Promise((resolve) => child.on("exit", resolve));
  const byId = new Map(rows().map((row) => [row.id, row]));
  assert.deepEqual(byId.get(2)!.result.tools!.map((tool) => tool.name), ["tool_search", "tool_call"]);
  assert.equal((JSON.parse(byId.get(3)!.result.content![0]!.text) as { matches: Array<{ name: string }> }).matches[0]!.name, "foundation_import");
  assert.equal(byId.get(4)!.result.content![0]!.text, `echo inputSchema ${JSON.stringify({ into: "a" })}`);
  assert.equal(code, 7);
});
