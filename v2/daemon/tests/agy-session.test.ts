import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { composeSpawn } from "../src/daemon.ts";
import { BUILTIN_AGENTS } from "../src/config.ts";
import { agySessionGeminiDir, prepareAgySessionGeminiDir, removeAgySessionGeminiDirs } from "../src/agySession.ts";

function accountHome(): { home: string; gemini: string; cleanup: () => void } {
  const home = mkdtempSync(join(tmpdir(), "hb-agy-session-"));
  const gemini = join(home, ".gemini");
  mkdirSync(join(gemini, "antigravity-cli"), { recursive: true });
  mkdirSync(join(gemini, "config", "skills"), { recursive: true });
  writeFileSync(join(gemini, "config", "config.json"), "{}");
  return { home, gemini, cleanup: () => rmSync(home, { recursive: true, force: true }) };
}

test("an agy session folder links everything of the account's gemini folder except mcp_config.json, which it writes for the session", () => {
  const { home, gemini, cleanup } = accountHome();
  try {
    writeFileSync(join(gemini, "config", "mcp_config.json"), JSON.stringify({ mcpServers: { own: { command: "/bin/own", args: [] } } }));
    const servers = { kernel: { type: "http" as const, url: "http://127.0.0.1:1/mcp", headers: { Authorization: "Bearer t" } } };
    const dir = prepareAgySessionGeminiDir(gemini, "bee-1", servers);
    assert.equal(dir, join(home, ".gemini-sessions", "bee-1"));
    assert.equal(dir, agySessionGeminiDir(gemini, "bee-1"));
    assert.equal(readlinkSync(join(dir, "antigravity-cli")), join(gemini, "antigravity-cli"));
    assert.equal(readlinkSync(join(dir, "config", "skills")), join(gemini, "config", "skills"));
    assert.equal(readlinkSync(join(dir, "config", "config.json")), join(gemini, "config", "config.json"));
    assert.equal(lstatSync(join(dir, "config")).isSymbolicLink(), false);
    const file = join(dir, "config", "mcp_config.json");
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.equal(statSync(join(dir, "config")).mode & 0o777, 0o700);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).mcpServers, { own: { command: "/bin/own", args: [] }, ...servers });
    assert.deepEqual(JSON.parse(readFileSync(join(gemini, "config", "mcp_config.json"), "utf8")).mcpServers, { own: { command: "/bin/own", args: [] } }, "the account's file is untouched");
  } finally {
    cleanup();
  }
});

test("preparing the folder again picks up what the account gained, repoints a stale link, keeps a file agy wrote there, and replaces the server list", () => {
  const { gemini, cleanup } = accountHome();
  try {
    const dir = prepareAgySessionGeminiDir(gemini, "bee-1", { first: { command: "/bin/first", args: [] } });
    writeFileSync(join(dir, "config", "projects.json"), "written by agy");
    rmSync(join(dir, "config", "skills"));
    symlinkSync("/nowhere", join(dir, "config", "skills"));
    mkdirSync(join(gemini, "antigravity"));
    mkdirSync(join(gemini, "config", "plugins"));
    writeFileSync(join(gemini, "config", "projects.json"), "the account's");
    assert.equal(prepareAgySessionGeminiDir(gemini, "bee-1", { second: { command: "/bin/second", args: [] } }), dir);
    assert.equal(readlinkSync(join(dir, "antigravity")), join(gemini, "antigravity"));
    assert.equal(readlinkSync(join(dir, "config", "plugins")), join(gemini, "config", "plugins"));
    assert.equal(readlinkSync(join(dir, "config", "skills")), join(gemini, "config", "skills"));
    assert.equal(readFileSync(join(dir, "config", "projects.json"), "utf8"), "written by agy");
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "config", "mcp_config.json"), "utf8")).mcpServers, { second: { command: "/bin/second", args: [] } });
  } finally {
    cleanup();
  }
});

test("an account with no config folder yet still gets a session folder, and an unsafe bee id is refused", () => {
  const home = mkdtempSync(join(tmpdir(), "hb-agy-session-"));
  try {
    mkdirSync(join(home, ".gemini", "antigravity-cli"), { recursive: true });
    const dir = prepareAgySessionGeminiDir(join(home, ".gemini"), "bee-2", { only: { command: "/bin/only", args: [] } });
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "config", "mcp_config.json"), "utf8")), { mcpServers: { only: { command: "/bin/only", args: [] } } });
    assert.throws(() => prepareAgySessionGeminiDir(join(home, ".gemini"), "../escape", {}), /not a safe folder name/);
    assert.equal(removeAgySessionGeminiDirs([home], "../escape"), 0);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("removing a bee's agy folders removes them in every account home that has one and nothing else", () => {
  const a = accountHome();
  const b = accountHome();
  const c = accountHome();
  try {
    const dirA = prepareAgySessionGeminiDir(a.gemini, "bee-1", { s: { command: "/bin/s", args: [] } });
    const dirB = prepareAgySessionGeminiDir(b.gemini, "bee-1", { s: { command: "/bin/s", args: [] } });
    const other = prepareAgySessionGeminiDir(a.gemini, "bee-2", { s: { command: "/bin/s", args: [] } });
    assert.equal(removeAgySessionGeminiDirs([a.home, b.home, c.home], "bee-1"), 2);
    assert.equal(existsSync(dirA), false);
    assert.equal(existsSync(dirB), false);
    assert.equal(existsSync(other), true);
    assert.equal(existsSync(join(a.gemini, "antigravity-cli")), true, "the link is removed, not what it points at");
    assert.equal(existsSync(join(a.gemini, "config", "skills")), true);
    assert.equal(removeAgySessionGeminiDirs([a.home, b.home, c.home], "bee-1"), 0);
  } finally {
    a.cleanup();
    b.cleanup();
    c.cleanup();
  }
});

test("composeSpawn agy: gateways and --mcp-config servers go to the session folder and agy is started in it; with none it runs in the account's folder", () => {
  const spec = BUILTIN_AGENTS.agy!;
  const gateway = { name: "hive", command: "/bin/hive-mcp", args: ["--stdio"], env: [{ name: "HIVE_BEE_ID", value: "b-1" }] };
  const files: Record<string, string> = { "/cfg/bee.json": JSON.stringify({ mcpServers: { kernel: { type: "http", url: "http://127.0.0.1:1/mcp", headers: { Authorization: "Bearer ${APIARY_MCP_TOKEN}" } }, stream: { type: "sse", url: "http://127.0.0.1:1/sse" } } }) };
  const read = (path: string) => files[path] ?? null;
  const asked: Array<{ accountGeminiDir: string; servers: unknown }> = [];
  const place = (accountGeminiDir: string, servers: unknown) => { asked.push({ accountGeminiDir, servers }); return "/acct/.gemini-sessions/b-1"; };
  const env = { HIVE_AGY_GEMINI_DIR: "/acct/.gemini", APIARY_MCP_TOKEN: "t-9" };
  const bee = { cwd: "/work", args: ["acp", "--mcp-config", "/cfg/bee.json", "--mcp-config", "/cfg/missing.json"], providerSessionId: null };

  const placed = composeSpawn(spec, "agy", bee, [gateway], null, env, read, place);
  assert.deepEqual(placed.args, ["acp", "--gemini-dir", "/acct/.gemini-sessions/b-1"]);
  assert.deepEqual(asked, [{ accountGeminiDir: "/acct/.gemini", servers: {
    hive: { command: "/bin/hive-mcp", args: ["--stdio"], env: { HIVE_BEE_ID: "b-1" } },
    kernel: { type: "http", url: "http://127.0.0.1:1/mcp", headers: { Authorization: "Bearer t-9" } },
  } }]);
  assert.deepEqual(placed.mcpConfigRefused, [
    { file: "/cfg/bee.json", name: "stream", reason: "sse transport is not supported for agy; use http" },
    { file: "/cfg/missing.json", name: "*", reason: "unreadable file" },
  ]);
  const setup = placed.adapter!.parseLine(JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} })).find((signal) => signal.kind === "respond");
  assert.deepEqual(setup?.kind === "respond" ? JSON.parse(setup.lines[0]!).params : null, { cwd: "/work", mcpServers: [] });

  asked.length = 0;
  const plain = composeSpawn(spec, "agy", { cwd: "/work", args: ["acp"], providerSessionId: null }, [], null, env, read, place);
  assert.deepEqual(plain.args, ["acp", "--gemini-dir", "/acct/.gemini"]);
  assert.deepEqual(asked, []);
  assert.equal(plain.mcpConfigRefused, undefined);

  const homeless = composeSpawn(spec, "agy", bee, [gateway], null, {}, read, place);
  assert.deepEqual(homeless.args, ["acp"]);
  assert.deepEqual(asked, []);
  assert.deepEqual(homeless.mcpConfigRefused?.filter((row) => row.file === "*").map((row) => [row.name, row.reason]), [
    ["hive", "no agy account folder to hold this session's MCP servers"],
    ["kernel", "no agy account folder to hold this session's MCP servers"],
  ]);
});
