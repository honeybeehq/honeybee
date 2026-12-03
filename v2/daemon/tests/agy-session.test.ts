import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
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

// What agy 1.5.21 keeps in a signed-in account's antigravity-cli folder (names
// from a real account home; the contents here are made up).
const CLI_DIRS = ["annotations", "bin", "brain", "builtin", "cache", "conversations", "crashes", "implicit", "log", "presence", "updater"];
const CLI_FILES = ["antigravity-oauth-token", "honeybee-auth.json", "conversation_summaries.db", "installation_id", "jetbox_summaries_proto.pb", "jetski_state.pbtxt", "last_check.timestamp"];
const SERVERS = { "apiary-kernel": { type: "http" as const, url: "http://127.0.0.1:1/mcp" }, foundation: { command: "/bin/foundation", args: ["mcp"] } };

function signedInAccountHome(): { home: string; gemini: string; cli: string; cleanup: () => void } {
  const made = accountHome();
  const cli = join(made.gemini, "antigravity-cli");
  for (const name of CLI_DIRS) mkdirSync(join(cli, name));
  for (const name of CLI_FILES) writeFileSync(join(cli, name), `the account's ${name}`, { mode: 0o600 });
  writeFileSync(join(cli, "conversation_summaries.db-shm"), "shm");
  writeFileSync(join(cli, "conversation_summaries.db-wal"), "wal");
  writeFileSync(join(cli, "log", "cli-1.log"), "log");
  symlinkSync("log/cli-1.log", join(cli, "cli.log"));
  writeFileSync(join(cli, "bin", "agentapi"), "binary");
  writeFileSync(join(cli, "builtin", "skill.md"), "a builtin skill");
  writeFileSync(join(cli, "conversations", "conv-1.pb"), "a conversation");
  for (const server of Object.keys(SERVERS)) {
    mkdirSync(join(cli, "mcp", server), { recursive: true });
    writeFileSync(join(cli, "mcp", server, "tools.json"), "written through the old shared folder");
  }
  writeFileSync(join(made.gemini, "config", ".migrated"), "");
  mkdirSync(join(made.gemini, "config", "projects"));
  return { ...made, cli };
}

function isRealDir(path: string): boolean {
  const info = lstatSync(path);
  return info.isDirectory() && !info.isSymbolicLink();
}

test("an agy session folder links everything of the account's gemini folder except mcp_config.json, which it writes for the session", () => {
  const { home, gemini, cleanup } = accountHome();
  try {
    writeFileSync(join(gemini, "config", "mcp_config.json"), JSON.stringify({ mcpServers: { own: { command: "/bin/own", args: [] } } }));
    const servers = { kernel: { type: "http" as const, url: "http://127.0.0.1:1/mcp", headers: { Authorization: "Bearer t" } } };
    const dir = prepareAgySessionGeminiDir(gemini, "bee-1", servers);
    assert.equal(dir, join(home, ".gemini-sessions", "bee-1"));
    assert.equal(dir, agySessionGeminiDir(gemini, "bee-1"));
    assert.equal(isRealDir(join(dir, "antigravity-cli")), true, "the session's own folder, never a link to the account's");
    assert.equal(isRealDir(join(dir, "antigravity-cli", "mcp")), true);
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
    assert.equal(existsSync(join(a.gemini, "antigravity-cli")), true, "the links are removed, not what they point at");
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

test("two sessions of one account each get an antigravity-cli/mcp folder of their own: no session shares the account's or another session's", () => {
  const { gemini, cli, cleanup } = signedInAccountHome();
  try {
    const one = prepareAgySessionGeminiDir(gemini, "bee-1", SERVERS);
    const two = prepareAgySessionGeminiDir(gemini, "bee-2", SERVERS);
    const mcp = (dir: string) => join(dir, "antigravity-cli", "mcp");
    for (const dir of [one, two]) {
      assert.equal(isRealDir(join(dir, "antigravity-cli")), true);
      assert.equal(isRealDir(mcp(dir)), true);
      assert.equal(statSync(join(dir, "antigravity-cli")).mode & 0o777, 0o700);
      assert.equal(statSync(mcp(dir)).mode & 0o777, 0o700);
      assert.deepEqual(readdirSync(mcp(dir)), [], "it starts empty: nothing is carried over from the account's shared folder");
    }
    const physical = [realpathSync(mcp(one)), realpathSync(mcp(two)), realpathSync(join(cli, "mcp"))];
    assert.equal(new Set(physical).size, 3, "three different folders on disk");
    assert.equal(statSync(mcp(one)).ino === statSync(mcp(two)).ino, false);
    assert.equal(physical[0], join(realpathSync(one), "antigravity-cli", "mcp"), "inside the session's own folder");

    for (const [dir, pid] of [[one, "1"], [two, "2"]] as const) {
      for (const server of Object.keys(SERVERS)) {
        mkdirSync(join(mcp(dir), server));
        writeFileSync(join(mcp(dir), server, "tools.json"), `written by agy ${pid}`);
      }
    }
    assert.equal(readFileSync(join(mcp(one), "apiary-kernel", "tools.json"), "utf8"), "written by agy 1");
    assert.equal(readFileSync(join(mcp(two), "apiary-kernel", "tools.json"), "utf8"), "written by agy 2");
    assert.equal(readFileSync(join(cli, "mcp", "apiary-kernel", "tools.json"), "utf8"), "written through the old shared folder", "the account's folder is not written");
    rmSync(join(mcp(one), "foundation"), { recursive: true });
    assert.equal(existsSync(join(mcp(two), "foundation", "tools.json")), true, "one session clearing a server's folder leaves the other's");
    assert.equal(existsSync(join(cli, "mcp", "foundation", "tools.json")), true);
  } finally {
    cleanup();
  }
});

test("everything else in antigravity-cli stays the account's: sign-in, conversations, builtin and state resolve to the account's files from every session", () => {
  const { gemini, cli, cleanup } = signedInAccountHome();
  try {
    const one = prepareAgySessionGeminiDir(gemini, "bee-1", SERVERS);
    const two = prepareAgySessionGeminiDir(gemini, "bee-2", SERVERS);
    for (const dir of [one, two]) {
      for (const name of [...CLI_DIRS, ...CLI_FILES, "cli.log"]) {
        assert.equal(readlinkSync(join(dir, "antigravity-cli", name)), join(cli, name), name);
      }
      for (const name of [...CLI_DIRS, ...CLI_FILES]) {
        assert.equal(realpathSync(join(dir, "antigravity-cli", name)), realpathSync(join(cli, name)), name);
      }
      assert.equal(realpathSync(join(dir, "antigravity-cli", "cli.log")), realpathSync(join(cli, "log", "cli-1.log")), "agy's own link to its newest log still leads there");
      assert.deepEqual(readdirSync(join(dir, "antigravity-cli")).sort(), [...CLI_DIRS, ...CLI_FILES, "cli.log", "mcp"].sort(), "and nothing else is there: no -wal or -shm link");
      assert.equal(readFileSync(join(dir, "antigravity-cli", "honeybee-auth.json"), "utf8"), "the account's honeybee-auth.json");
      assert.equal(readFileSync(join(dir, "antigravity-cli", "builtin", "skill.md"), "utf8"), "a builtin skill");
      assert.equal(readFileSync(join(dir, "antigravity-cli", "conversations", "conv-1.pb"), "utf8"), "a conversation", "a conversation saved before the session had this folder still resumes");
      assert.equal(readlinkSync(join(dir, "config", "projects")), join(gemini, "config", "projects"));
      assert.equal(readlinkSync(join(dir, "config", ".migrated")), join(gemini, "config", ".migrated"));
    }

    writeFileSync(join(one, "antigravity-cli", "antigravity-oauth-token"), "refreshed by agy in session one");
    assert.equal(lstatSync(join(one, "antigravity-cli", "antigravity-oauth-token")).isSymbolicLink(), true, "agy rewrites its token in place, so the link stays");
    assert.equal(readFileSync(join(cli, "antigravity-oauth-token"), "utf8"), "refreshed by agy in session one", "a token agy refreshes in a session lands in the account");
    assert.equal(statSync(join(cli, "antigravity-oauth-token")).mode & 0o777, 0o600);
    assert.equal(readFileSync(join(two, "antigravity-cli", "antigravity-oauth-token"), "utf8"), "refreshed by agy in session one", "and the other session reads it");
    writeFileSync(join(cli, "antigravity-oauth-token"), "signed in again");
    assert.equal(readFileSync(join(one, "antigravity-cli", "antigravity-oauth-token"), "utf8"), "signed in again", "a new sign-in in the account reaches a session without preparing it again");

    writeFileSync(join(one, "antigravity-cli", "conversations", "conv-2.pb"), "started in session one");
    assert.equal(readFileSync(join(cli, "conversations", "conv-2.pb"), "utf8"), "started in session one", "a session's conversation is kept in the account");
    assert.equal(readFileSync(join(two, "antigravity-cli", "conversations", "conv-2.pb"), "utf8"), "started in session one");
  } finally {
    cleanup();
  }
});

test("a SQLite database linked from the account keeps its -wal and -shm beside the account's file, and a database the session owns never gets the account's", () => {
  const { gemini, cli, cleanup } = signedInAccountHome();
  try {
    for (const suffix of ["", "-shm", "-wal"]) rmSync(join(cli, `conversation_summaries.db${suffix}`));
    const seed = new DatabaseSync(join(cli, "conversation_summaries.db"));
    seed.exec("PRAGMA journal_mode=WAL; CREATE TABLE summaries(id TEXT); INSERT INTO summaries VALUES ('conv-1')");
    const one = prepareAgySessionGeminiDir(gemini, "bee-1", SERVERS);
    const two = prepareAgySessionGeminiDir(gemini, "bee-2", SERVERS);
    const first = new DatabaseSync(join(one, "antigravity-cli", "conversation_summaries.db"));
    const second = new DatabaseSync(join(two, "antigravity-cli", "conversation_summaries.db"));
    first.exec("INSERT INTO summaries VALUES ('conv-2')");
    second.exec("INSERT INTO summaries VALUES ('conv-3')");
    const ids = (db: DatabaseSync) => db.prepare("SELECT id FROM summaries ORDER BY id").all().map((row) => row.id);
    assert.deepEqual(ids(first), ["conv-1", "conv-2", "conv-3"]);
    assert.deepEqual(ids(seed), ["conv-1", "conv-2", "conv-3"], "both sessions and the account write one database through one log");
    assert.equal(existsSync(join(cli, "conversation_summaries.db-wal")), true);
    for (const dir of [one, two]) {
      assert.deepEqual(readdirSync(join(dir, "antigravity-cli")).filter((name) => name.startsWith("conversation_summaries")), ["conversation_summaries.db"], "no log of its own in the session's folder");
    }
    for (const db of [first, second, seed]) db.close();

    const fresh = signedInAccountHome();
    try {
      for (const suffix of ["", "-shm", "-wal"]) rmSync(join(fresh.cli, `conversation_summaries.db${suffix}`));
      const dir = prepareAgySessionGeminiDir(fresh.gemini, "bee-3", SERVERS);
      const own = new DatabaseSync(join(dir, "antigravity-cli", "conversation_summaries.db"));
      own.exec("PRAGMA journal_mode=WAL; CREATE TABLE summaries(id TEXT); INSERT INTO summaries VALUES ('the session')");
      own.close();
      const theirs = new DatabaseSync(join(fresh.cli, "conversation_summaries.db"));
      theirs.exec("PRAGMA journal_mode=WAL; CREATE TABLE summaries(id TEXT); INSERT INTO summaries VALUES ('the account')");
      assert.equal(existsSync(join(fresh.cli, "conversation_summaries.db-wal")), true);
      prepareAgySessionGeminiDir(fresh.gemini, "bee-3", SERVERS);
      assert.equal(lstatSync(join(dir, "antigravity-cli", "conversation_summaries.db")).isSymbolicLink(), false, "a database agy made in the session's folder stays the session's");
      for (const suffix of ["-wal", "-shm"]) {
        const path = join(dir, "antigravity-cli", `conversation_summaries.db${suffix}`);
        assert.equal(existsSync(path) && lstatSync(path).isSymbolicLink(), false, `no link to the account's ${suffix} beside it`);
      }
      const again = new DatabaseSync(join(dir, "antigravity-cli", "conversation_summaries.db"));
      assert.deepEqual(again.prepare("SELECT id FROM summaries").all().map((row) => row.id), ["the session"]);
      again.close();
      theirs.close();
    } finally {
      fresh.cleanup();
    }
  } finally {
    cleanup();
  }
});

test("a session folder made when antigravity-cli was one link to the account's is upgraded in place: no EEXIST, nothing of the account's or the session's is lost", () => {
  const { home, gemini, cli, cleanup } = signedInAccountHome();
  try {
    const dir = join(home, ".gemini-sessions", "bee-old");
    mkdirSync(join(dir, "config"), { recursive: true, mode: 0o700 });
    symlinkSync(cli, join(dir, "antigravity-cli"));
    for (const name of [".migrated", "config.json", "projects", "skills"]) symlinkSync(join(gemini, "config", name), join(dir, "config", name));
    writeFileSync(join(dir, "config", "mcp_config.json"), JSON.stringify({ mcpServers: { old: { command: "/bin/old", args: [] } } }), { mode: 0o600 });
    writeFileSync(join(dir, "config", "written-by-agy.json"), "kept");
    const before = readdirSync(cli).sort();

    assert.equal(prepareAgySessionGeminiDir(gemini, "bee-old", SERVERS), dir);
    assert.equal(isRealDir(join(dir, "antigravity-cli")), true, "the link became the session's own folder");
    assert.equal(isRealDir(join(dir, "antigravity-cli", "mcp")), true);
    assert.deepEqual(readdirSync(join(dir, "antigravity-cli", "mcp")), []);
    assert.deepEqual(readdirSync(cli).sort(), before, "the account's folder has every entry it had");
    assert.equal(readFileSync(join(cli, "mcp", "apiary-kernel", "tools.json"), "utf8"), "written through the old shared folder", "removing the link removed nothing behind it");
    assert.equal(readFileSync(join(cli, "antigravity-oauth-token"), "utf8"), "the account's antigravity-oauth-token");
    assert.equal(readFileSync(join(dir, "antigravity-cli", "conversations", "conv-1.pb"), "utf8"), "a conversation", "the session's conversation, kept in the account, still resumes");
    assert.equal(readFileSync(join(dir, "antigravity-cli", "honeybee-auth.json"), "utf8"), "the account's honeybee-auth.json");
    assert.equal(readFileSync(join(dir, "config", "written-by-agy.json"), "utf8"), "kept");
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(dir, "config", "mcp_config.json"), "utf8")).mcpServers), Object.keys(SERVERS));

    writeFileSync(join(dir, "antigravity-cli", "mcp", "marker"), "this session's");
    assert.equal(prepareAgySessionGeminiDir(gemini, "bee-old", SERVERS), dir, "and preparing it again changes nothing");
    assert.equal(readFileSync(join(dir, "antigravity-cli", "mcp", "marker"), "utf8"), "this session's");
    assert.equal(existsSync(join(cli, "mcp", "marker")), false);
  } finally {
    cleanup();
  }
});

test("upgrading survives a link that leads nowhere and a link left at mcp, and never follows either", () => {
  const { home, gemini, cli, cleanup } = signedInAccountHome();
  try {
    const dangling = join(home, ".gemini-sessions", "bee-dangling");
    mkdirSync(dangling, { recursive: true });
    symlinkSync(join(home, "gone", "antigravity-cli"), join(dangling, "antigravity-cli"));
    assert.equal(prepareAgySessionGeminiDir(gemini, "bee-dangling", SERVERS), dangling);
    assert.equal(isRealDir(join(dangling, "antigravity-cli", "mcp")), true);
    assert.equal(existsSync(join(home, "gone")), false, "nothing is made where the old link pointed");

    const linked = prepareAgySessionGeminiDir(gemini, "bee-linked", SERVERS);
    rmSync(join(linked, "antigravity-cli", "mcp"), { recursive: true });
    symlinkSync(join(cli, "mcp"), join(linked, "antigravity-cli", "mcp"));
    prepareAgySessionGeminiDir(gemini, "bee-linked", SERVERS);
    assert.equal(isRealDir(join(linked, "antigravity-cli", "mcp")), true, "a link to the account's mcp folder is replaced by a folder of the session's own");
    assert.deepEqual(readdirSync(join(linked, "antigravity-cli", "mcp")), []);
    assert.deepEqual(readdirSync(join(cli, "mcp")).sort(), Object.keys(SERVERS).sort(), "and the account's is left as it was");
  } finally {
    cleanup();
  }
});

test("preparing a session's antigravity-cli again keeps its mcp folder and what agy made there, and links what the account gained", () => {
  const { gemini, cli, cleanup } = signedInAccountHome();
  try {
    const dir = prepareAgySessionGeminiDir(gemini, "bee-1", SERVERS);
    const own = join(dir, "antigravity-cli");
    mkdirSync(join(own, "mcp", "apiary-kernel"));
    writeFileSync(join(own, "mcp", "apiary-kernel", "tools.json"), "this session's tools");
    writeFileSync(join(own, "made-by-agy.pb"), "the session's");
    rmSync(join(own, "cli.log"));
    symlinkSync("log/cli-2.log", join(own, "cli.log"));
    mkdirSync(join(cli, "new-in-account"));
    writeFileSync(join(cli, "made-by-agy.pb"), "the account's");
    writeFileSync(join(cli, "mcp", "apiary-kernel", "tools.json"), "another agy wrote the account's shared folder");

    assert.equal(prepareAgySessionGeminiDir(gemini, "bee-1", SERVERS), dir);
    assert.equal(readFileSync(join(own, "mcp", "apiary-kernel", "tools.json"), "utf8"), "this session's tools", "its tool definitions are kept across a restart");
    assert.equal(readlinkSync(join(own, "new-in-account")), join(cli, "new-in-account"));
    assert.equal(readFileSync(join(own, "made-by-agy.pb"), "utf8"), "the session's", "a file agy made in the session's folder is kept");
    assert.equal(readlinkSync(join(own, "cli.log")), join(cli, "cli.log"), "a link agy repointed is led back to the account's");
    assert.equal(isRealDir(join(own, "mcp")), true);

    assert.equal(removeAgySessionGeminiDirs([join(gemini, "..")], "bee-1"), 1);
    assert.equal(existsSync(dir), false);
    assert.equal(readFileSync(join(cli, "antigravity-oauth-token"), "utf8"), "the account's antigravity-oauth-token", "removing the session removes its links and its mcp folder, never the account's files");
    assert.equal(readFileSync(join(cli, "conversations", "conv-1.pb"), "utf8"), "a conversation");
    assert.equal(existsSync(join(cli, "new-in-account")), true);
    assert.equal(existsSync(join(cli, "mcp", "foundation", "tools.json")), true);
  } finally {
    cleanup();
  }
});
