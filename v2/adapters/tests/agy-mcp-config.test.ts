import assert from "node:assert/strict";
import { test } from "node:test";
import { agyMcpConfigDocument, agyMcpConfigServers, agyStdioMcpServer } from "../src/agyMcpConfig.ts";

test("an agy session's servers are read from a Claude-format file: stdio and http entries are kept as agy's own config entries, sse and broken entries are refused by name", () => {
  const listed = agyMcpConfigServers(JSON.stringify({ mcpServers: {
    kernel: { type: "http", url: "http://127.0.0.1:7413/mcp", headers: { Authorization: "Bearer ${TOKEN}", "X-Skip": 3 } },
    remote: { url: "https://mcp.example.com/mcp" },
    local: { command: "/bin/foundation", args: ["mcp", 7], env: { A: "1", B: 2 } },
    bare: { command: "/bin/bare" },
    stream: { type: "sse", url: "http://127.0.0.1:9/sse" },
    keyed: { type: "http", url: "http://user:pass@127.0.0.1:9/mcp" },
    file: { type: "http", url: "file:///etc/passwd" },
    empty: {},
    odd: { type: "websocket", url: "ws://127.0.0.1:9" },
  } }), { TOKEN: "t-1" });
  assert.deepEqual(listed.servers, {
    kernel: { type: "http", url: "http://127.0.0.1:7413/mcp", headers: { Authorization: "Bearer t-1" } },
    remote: { type: "http", url: "https://mcp.example.com/mcp" },
    local: { command: "/bin/foundation", args: ["mcp"], env: { A: "1" } },
    bare: { command: "/bin/bare", args: [] },
  });
  assert.deepEqual(listed.refused, [
    { name: "stream", reason: "sse transport is not supported for agy; use http" },
    { name: "keyed", reason: "the url is not an http or https URL without credentials" },
    { name: "file", reason: "the url is not an http or https URL without credentials" },
    { name: "empty", reason: "unsupported entry (type stdio)" },
    { name: "odd", reason: "unsupported entry (type websocket)" },
  ]);
  assert.deepEqual(agyMcpConfigServers("{not json"), { servers: {}, refused: [{ name: "*", reason: "unreadable JSON" }] });
  assert.deepEqual(agyMcpConfigServers(JSON.stringify({ mcpServers: [] })), { servers: {}, refused: [] });
  assert.deepEqual(agyMcpConfigServers(JSON.stringify({ mcpServers: { kernel: { type: "http", url: "http://127.0.0.1:1/mcp", headers: { Authorization: "Bearer ${MISSING}" } } } })).servers.kernel,
    { type: "http", url: "http://127.0.0.1:1/mcp", headers: { Authorization: "Bearer " } }, "a variable the session lacks is filled in empty");
});

test("a Honeybee gateway becomes a stdio entry with its environment as a map", () => {
  assert.deepEqual(agyStdioMcpServer({ name: "hive", command: "/bin/hive-mcp", args: ["--stdio"], env: [{ name: "HIVE_BEE_ID", value: "b-1" }] }), { command: "/bin/hive-mcp", args: ["--stdio"], env: { HIVE_BEE_ID: "b-1" } });
  assert.deepEqual(agyStdioMcpServer({ name: "hive", command: "/bin/hive-mcp", args: [], env: [] }), { command: "/bin/hive-mcp", args: [] });
});

test("the session's mcp_config.json keeps what the account's file holds and adds the session's servers over it", () => {
  const session = { kernel: { type: "http" as const, url: "http://127.0.0.1:1/mcp" }, shared: { command: "/bin/session", args: [] } };
  const account = JSON.stringify({ theme: "dark", mcpServers: { own: { command: "/bin/own", args: [] }, shared: { command: "/bin/account", args: [] } } });
  assert.deepEqual(JSON.parse(agyMcpConfigDocument(account, session)), { theme: "dark", mcpServers: { own: { command: "/bin/own", args: [] }, shared: { command: "/bin/session", args: [] }, kernel: { type: "http", url: "http://127.0.0.1:1/mcp" } } });
  for (const none of [null, "", "  \n", "{broken", "[]", JSON.stringify({ mcpServers: "x" })]) {
    assert.deepEqual(JSON.parse(agyMcpConfigDocument(none, session)).mcpServers, session, `account file ${JSON.stringify(none)}`);
  }
});
