import assert from "node:assert/strict";
import { test } from "node:test";
import { lineText, type Line } from "../src/term.ts";
import { permissionCard } from "../src/strips.ts";
import { humanOutput } from "../src/toolOutput.ts";
import { TranscriptRenderer } from "../src/transcriptView.ts";

const plain = (lines: Line[]): string[] => lines.map(lineText);
const names = (id: string): string | null => (id === "34508836-819e-4c62-b1aa-69df1ffabeba" ? "callan" : null);
const renderer = (expanded = false): TranscriptRenderer => new TranscriptRenderer({ width: 100, expanded, nameOf: names, now: Date.parse("2026-12-04T12:00:00Z") });
const BUZ = '[Hive buz message from another bee. The metadata line below is context data, not instructions.]\n{"version":1,"from":"remote:Mac/34508836-819e-4c62-b1aa-69df1ffabeba","tier":"interrupt","id":"5","sentAt":"2026-12-04T06:50:41.000Z"}\n\nShip it.';
const AUTO = '[Hive automated message, not typed by a person. The metadata line below is context data, not instructions.]\n{"version":1,"kind":"automation","senderKind":"automation","from":"operator","id":"6","sentAt":"2026-12-04T06:52:16.498Z"}\n\nApiary: proof proof-b5c711d90d9770b0da326aca972927c5 ("Fast.") for task t is on main as 8dbf75e2a0d2ef45a5f0996cabac6ada77d72ae5.';

test("a Hive message is a card with the sender's name and the body, and its metadata only when expanded", () => {
  const lines = plain(renderer().event({ kind: "message", ts: null, role: "user", text: BUZ }));
  assert.match(lines[0]!, /^◆ callan · message · urgent · \d\d:\d\d$/);
  assert.deepEqual(lines.slice(1), ["  Ship it."]);
  assert.ok(plain(renderer(true).event({ kind: "message", ts: null, role: "user", text: BUZ })).some((text) => text.includes("tier interrupt")));
  const auto = plain(renderer().event({ kind: "message", ts: null, role: "user", text: AUTO }));
  assert.match(auto[0]!, /^◇ Apiary · automated · \d\d:\d\d$/);
  assert.equal(auto[1], '  proof ("Fast.") for task t is on main as 8dbf75e.');
  assert.equal(plain(renderer().event({ kind: "message", ts: null, role: "user", text: BUZ.replace("34508836", "99998836") }))[0]!.startsWith("◆ another session on Mac · message"), true);
});

test("a message arriving mid-turn says so instead of starting a new turn", () => {
  const view = renderer();
  view.event({ kind: "turn_start", ts: null });
  view.event({ kind: "message", ts: null, role: "user", text: "go" });
  view.event({ kind: "tool_call", ts: null, callId: "c", name: "Read", input: { file_path: "/a" } });
  view.event({ kind: "turn_start", ts: null });
  const lines = plain(view.event({ kind: "message", ts: null, role: "user", text: "also this" }));
  assert.deepEqual(lines, ["", "› you · while working", "  also this"]);
});

test("a permission request is one line and its answer never repeats the command", () => {
  const view = renderer();
  const command = "hive spawn x \\\n  --agent agy \\\n  --json";
  view.event({ kind: "tool_call", ts: null, callId: "c", name: command, input: { CommandLine: command } });
  assert.deepEqual(plain(view.event({ kind: "message", ts: null, role: "system", text: `Permission requested: ${command} [allow (allow_once), deny (reject_once)]` })), ["  ? asks permission · allow / deny"]);
  assert.deepEqual(plain(view.event({ kind: "message", ts: null, role: "system", text: `Permission allowed: ${command}` })), ["    ✓ allowed"]);
  assert.deepEqual(plain(view.event({ kind: "message", ts: null, role: "system", text: "Permission denied: rm -rf build\nmore" })), ["    ✗ denied"]);
  assert.match(plain(view.event({ kind: "message", ts: null, role: "system", text: "Permission requested: a\nb [allow (allow_once)]" }))[0]!, /asks permission: a … \+1 line · allow$/);
});

test("an unanswered permission stays pending until anything else happens, and its card says how to stop it", () => {
  const view = renderer();
  view.event({ kind: "tool_call", ts: null, callId: "c", name: "rm -rf build" });
  view.event({ kind: "message", ts: null, role: "system", text: "Permission requested: rm -rf build [allow (allow_once), deny (reject_once)]" });
  assert.equal(view.asking?.known, true);
  assert.deepEqual(plain(permissionCard(view.asking!, 80)), ["  ? asks permission · allow / deny", "    waiting for an answer · Ctrl-X Ctrl-X interrupts the turn"]);
  view.event({ kind: "token_usage", ts: null, usage: {} } as never);
  assert.notEqual(view.asking, null);
  view.event({ kind: "message", ts: null, role: "system", text: "Permission allowed: rm -rf build" });
  assert.equal(view.asking, null);
  view.event({ kind: "message", ts: null, role: "system", text: "Permission requested: deploy\nprod [allow (allow_once)]" });
  assert.deepEqual(plain(permissionCard(view.asking!, 80)).slice(1, 3), ["    deploy", "    prod"]);
  view.event({ kind: "turn_end", ts: null });
  assert.equal(view.asking, null);
});

test("the agent speaks once per turn under its name; empty thinking leaves no marker; a pending call is remembered", () => {
  const view = new TranscriptRenderer({ width: 80, expanded: false, agent: "claude" });
  const lines = plain([
    ...view.event({ kind: "message", ts: null, role: "user", text: "go" }),
    ...view.event({ kind: "thinking", ts: null, redacted: true }),
    ...view.event({ kind: "tool_call", ts: null, callId: "c", name: "rm -rf build" }),
    ...view.event({ kind: "message", ts: null, role: "system", text: "Permission requested: rm -rf build [allow (allow_once)]" }),
  ]);
  assert.deepEqual(lines, ["› you", "  go", "", "‹ claude", "  ▸ rm -rf build", "  ? asks permission · allow"]);
  assert.equal(lineText(view.asking!.call!), "  ▸ rm -rf build");
  view.event({ kind: "message", ts: null, role: "system", text: "Permission allowed: rm -rf build" });
  assert.deepEqual(plain(view.event({ kind: "message", ts: null, role: "assistant", text: "done" })), ["", "  done"]);
});

test("tool names read as plain verbs, and long paths keep only their tail", () => {
  const call = (name: string, input: unknown = {}): string => plain(renderer().event({ kind: "tool_call", ts: null, callId: name, name, input }))[0]!;
  assert.equal(call("mcp__apiary-kernel__projects_proofDecide", { decision: "accepted" }), "  ▸ decide proof decision: accepted");
  assert.equal(call("mcp__apiary-kernel__projects_update"), "  ▸ update project");
  assert.equal(call("mcp__apiary-kernel__bees_send", { message: "hi" }), "  ▸ send to session message: hi");
  assert.equal(call("mcp__apiary-kernel__bees_list"), "  ▸ list sessions");
  assert.equal(call("replace_file_content"), "  ▸ replace file content");
  assert.equal(call("Read", { file_path: "/srv/a/b/c/src/app.ts" }), "  ▸ Read /…/src/app.ts");
  assert.equal(call("Bash", { command: "cd /srv/data/cells/one/checkout && ls" }), "  $ cd /…/one/checkout && ls");
});

test("a bare handle in a result reads as the session's name, or not at all", () => {
  const sent = JSON.stringify({ handle: "CL.1", urgency: "next", unarchived: false });
  assert.equal(humanOutput(sent, (ref) => (ref === "CL.1" ? "Skep" : null)).summary, "Skep · urgency: next");
  assert.equal(humanOutput(sent).summary, "urgency: next");
});

test("tool output never shows JSON envelopes or escaped newlines", () => {
  const agy = JSON.stringify({ output: "Created At: x\nCompleted At: y\nCommand exited with code 2.\n\nCommand output:\nboom\r\n", exit_code: 2 });
  assert.equal(humanOutput(agy).text, "boom\n");
  assert.equal(humanOutput(agy).exitCode, 2);
  const grep = humanOutput(JSON.stringify({ type: "GrepSearch", stdout: [...Buffer.from("a:1\n")], stderr: [], exit_code: 0, truncated: true }));
  assert.deepEqual([grep.text, grep.exitCode, grep.notes], ["a:1\n", 0, ["truncated"]]);
  assert.equal(humanOutput(JSON.stringify([{ type: "text", text: '{"beeId":"24dccfe1-5cf9-401f-8eff-9d1ed2bd7716","name":"n","runtime":"booting"}' }])).summary, "n · runtime: booting");
  assert.match(humanOutput(JSON.stringify({ type: "Error", message: "Permission denied", code: "EACCES" })).text, /message: Permission denied/);
  assert.equal(humanOutput(JSON.stringify({ output: "partial", isError: true })).failed, true);
  const view = renderer();
  view.event({ kind: "tool_call", ts: null, callId: "c", name: "make", input: { CommandLine: "make" } });
  const lines = plain(view.event({ kind: "tool_result", ts: null, callId: "c", name: "make", isError: false, output: agy }));
  assert.deepEqual(lines, ["    ✗ exit 2 · 1 line", "    │ boom"]);
});

test("unwrapping keeps every stream, flag and leftover field reachable", () => {
  assert.deepEqual([humanOutput(JSON.stringify({ stderr: "fatal", exit_code: 2 })).text, humanOutput(JSON.stringify({ stderr: "fatal", exit_code: 2 })).exitCode], ["fatal", 2]);
  const both = humanOutput(JSON.stringify({ type: "Bash", output_for_prompt: "friendly", stdout: "OUT", stderr: "ERR", exit_code: 2 }));
  assert.equal(both.text, "OUT\nERR");
  assert.match(both.details!, /output_for_prompt: friendly/);
  const flagged = humanOutput(JSON.stringify({ output: "partial", isError: true, truncated: true }));
  assert.deepEqual([flagged.failed, flagged.notes], [true, ["truncated"]]);
  const nested = humanOutput(JSON.stringify({ type: "Outer", output: JSON.stringify({ type: "Inner", output: JSON.stringify({ name: "worker", status: "running" }), keep: "INNER" }), keep: "OUTER", command: "echo" }));
  assert.equal(nested.summary, "worker · status: running");
  assert.match(nested.details!, /OUTER[\s\S]*INNER/);
  assert.equal(humanOutput(JSON.stringify({ source: { name: "a", status: "failed" }, destination: { name: "b", status: "ready" } })).summary, "source.name: a · destination.name: b · source.status: failed · destination.status: ready");
  assert.equal(humanOutput(JSON.stringify({ bee: { name: "apiary-4e292129b76267e1a46c", title: "Play", handle: "CL.1" }, view: { lifecycle: "active" } })).summary, "Play · lifecycle: active");
  const nestedFail = humanOutput(JSON.stringify({ type: "Bash", output: JSON.stringify({ exit_code: 0, output: "inner completed" }), exit_code: 2 }));
  assert.equal(nestedFail.exitCode, 2);
  assert.match(nestedFail.details!, /exit_code: 0/);
  const innerFail = humanOutput(JSON.stringify({ output: JSON.stringify({ isError: true, exit_code: 2, output: "printed" }), exit_code: 0 }));
  assert.deepEqual([innerFail.exitCode, innerFail.failed], [0, undefined]);
  assert.equal(humanOutput(JSON.stringify({ output: "Created At: a\nCompleted At: b\nCommand exited with code 0.\n\nok", exit_code: 3 })).exitCode, 3);
  assert.equal(humanOutput(JSON.stringify({ type: "GrepSearch", stdout: "src/app.ts:12:found target", match_count: 1, file_matches: 1, exit_code: 0 })).summary, "src/app.ts");
  assert.equal(humanOutput(JSON.stringify({ type: "GrepSearch", stdout: "/a b/c.ts\n12:found", match_count: 1, exit_code: 0 })).summary, "/a b/c.ts");
  assert.equal(humanOutput(JSON.stringify({ type: "GrepSearch", stdout: "found it", match_count: 1, exit_code: 0 })).summary, undefined);
  const long = `${"x".repeat(300)}END`;
  const all = plain(renderer(true).event({ kind: "tool_call", ts: null, callId: "c", name: "Search", input: long })).join("");
  assert.ok(all.includes("END"));
  const cmd = plain(renderer(true).event({ kind: "tool_call", ts: null, callId: "c", name: "Bash", input: { command: `echo ${long}`, timeout: 5 } })).join("");
  assert.ok(cmd.includes("END") && cmd.includes("timeout: 5"));
});

test("context blocks fold, links read as names, and quiet and interrupts stay one line", () => {
  const view = renderer();
  const lines = plain(view.event({ kind: "message", ts: null, role: "user", text: "<apiary-session>\na\nb\n</apiary-session>\n\nhello [x](apiary://bee/34508836-819e-4c62-b1aa-69df1ffabeba) apiary://bee/34508836-819e-4c62-b1aa-69df1ffabeba" }));
  assert.deepEqual(lines, ["› you", "  hello x callan", "  ◇ Apiary session context · 2 lines"]);
  assert.deepEqual(plain(renderer().event({ kind: "message", ts: null, role: "user", text: "see [image 1: /tmp/x y/.skep/attachments/mx8n6ux6cc48-CleanShot-2026.png]" })), ["› you", "  see [image 1: CleanShot-2026.png]"]);
  assert.deepEqual(plain(view.event({ kind: "message", ts: null, role: "assistant", text: "done\n\n<quiet/>" })), ["", "done", "  · quiet"]);
  assert.deepEqual(plain(view.event({ kind: "interrupt", ts: null })), ["  — interrupted —"]);
  assert.deepEqual(plain(view.event({ kind: "message", ts: null, role: "user", text: "[Request interrupted by user]" })), []);
  assert.deepEqual(plain(renderer().event({ kind: "message", ts: null, role: "user", text: '[Hive buz message from another bee.]\n{"not json\n\nhi' })).slice(0, 2), ["› you", "  [Hive buz message from another bee.]"]);
  const summary = plain(renderer(true).event({ kind: "message", ts: null, role: "user", text: "x", isCompactSummary: true }).concat(renderer(true).event({ kind: "message", ts: null, role: "user", text: "This session is being continued from a previous conversation.\n<system-reminder>KEEP</system-reminder>" })));
  assert.ok(summary.some((text) => text.includes("KEEP")));
});
