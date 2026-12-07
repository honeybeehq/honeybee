/**
 * The native login worker (tmux-independent login): the output parser over
 * fragmented chunks, ANSI redraws, URLs split across chunks, repeated and
 * withdrawn prompts, failure cues, bounded buffers and secret masking; and
 * the pipe backend end to end against the fake login CLI (URL → prompt →
 * typed input → credential → exit; kill terminates the whole group).
 * SAFETY: temp dirs only; never a real vendor CLI.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ACCOUNT_RECIPES, LOGIN_FIELD_CODE, recipeFor, type LoginCliSpec } from "../../core/src/index.ts";
import { LoginOutputParser, LoginWorker, cleanTerminalText, ensurePtySpawnHelperExecutable, loadNodePtySpawner, pipeSpawner, type LoginWorkerEvent } from "../src/loginWorker.ts";
import { waitFor } from "./helpers.ts";
import { CODEX_DEVICE_CODE, CODEX_DEVICE_CUE_LINE, CODEX_DEVICE_URL, codexDeviceAuthOutput, splitAfterCueLine, withoutColor } from "./fixtures/codex-device-auth.ts";

const here = dirname(fileURLToPath(import.meta.url));
const FAKE_CLI = join(here, "..", "..", "driver-hsr", "test-agent", "fake-login-cli.mjs");

const CUES: LoginCliSpec["cues"] = {
  url: "(https?://[^\\s'\"<>)\\]]+)",
  userCode: "\\b(?:code|enter)[^\\n]{0,40}?\\b([A-Z0-9]{4,6}-[A-Z0-9]{4,6})\\b",
  prompts: [
    { match: "(paste|enter)[^\\n]{0,60}\\b(code|token)\\b[^\\n]{0,40}[:>]\\s*$", field: LOGIN_FIELD_CODE },
    { match: "(paste|enter)[^\\n]{0,60}\\bapi[ -]?key\\b[^\\n]{0,40}[:>]\\s*$", field: { ...LOGIN_FIELD_CODE, id: "apiKey", label: "API key" } },
  ],
  failure: ["\\b(login|authentication) (failed|error)\\b"],
};

test("worker.parser: Codex browser login ignores its callback listener in every chunk layout", () => {
  const method = recipeFor("codex")?.loginFlow?.methods.find((candidate) => candidate.id === "codex-browser");
  assert.ok(method?.run.mode === "cli");
  const url = "https://auth.openai.com/oauth/authorize?client_id=fixture&redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback&state=synthetic";
  const output = `Starting local login server on http://localhost:1455.\nIf your browser did not open, navigate to this URL to authenticate:\n\n${url}\n`;
  // The callback banner must never become a transient browser-open event,
  // whether PTY writes arrive together, split inside a URL, or byte by byte.
  for (const chunks of [[output], [...output], [output.slice(0, 65), output.slice(65)]]) {
    const parser: LoginOutputParser = new LoginOutputParser({ cues: method.run.cli.cues, settleMs: 50 });
    for (const [index, chunk] of chunks.entries()) {
      const state = parser.feed(chunk, index);
      assert.ok(state.url === null || state.url === url, `unexpected browser target: ${state.url}`);
    }
    assert.equal(parser.state().url, url);
    parser.feed("Callback received at http://localhost:1455/auth/callback?code=synthetic\n", output.length + 1);
    assert.equal(parser.state().url, url, "callback diagnostics cannot replace the authorization URL");
  }
});

test("worker.parser: Cursor only publishes the agent login link", () => {
  const method = recipeFor("cursor")?.loginFlow.methods.find((candidate) => candidate.id === "cursor-browser");
  assert.ok(method?.run.mode === "cli");
  const parser = new LoginOutputParser({ cues: method.run.cli.cues });
  const diagnostic = "Or, install Cursor at https://cursor.com/download\n";
  const url = "https://cursor.com/loginDeepControl?challenge=fixture&uuid=fixture&mode=login&redirectTarget=cli";
  assert.equal(parser.feed(diagnostic, 0).url, null);
  assert.equal(parser.feed("Open a browser and navigate to this link: " + url + "\n", 1).url, url);
  assert.equal(parser.feed(diagnostic, 2).url, url);
});

test("worker.clean: ANSI/OSC sequences are stripped and \\r redraws resolve to the last overwrite", () => {
  assert.equal(cleanTerminalText("\u001b[36m⠋ Starting\r\u001b[K⠙ Starting login\r\u001b[K⠹ Done\u001b[0m\nnext"), "⠹ Done\nnext");
  assert.equal(cleanTerminalText("\u001b]0;title\u0007plain\u001b[?25l"), "plain");
  assert.equal(cleanTerminalText("abc\rxy"), "xy");
});

test("worker.parser: a URL split across chunks is reported once, whole, and only once; a reissued URL is a change", () => {
  const p = new LoginOutputParser({ cues: CUES, settleMs: 50 });
  const url = "https://auth.example.com/oauth/authorize?client_id=abc&code_challenge=xyz&state=s1";
  p.feed(`Navigate to this URL:\n\n${url.slice(0, 40)}`, 1000);
  assert.equal(p.state().url, null, "a half-written URL is not reported");
  p.feed(`${url.slice(40)}\n`, 1010);
  assert.equal(p.state().url, url);
  p.feed(`${url}\n`, 1020);
  assert.equal(p.state().url, url, "the same URL again is not a change");
  p.feed("Open https://auth.example.com/oauth/authorize?state=s2 instead.\n", 1030);
  assert.equal(p.state().url, "https://auth.example.com/oauth/authorize?state=s2", "a different URL is a reissue");
});

test("worker.parser: a URL with no trailing newline is reported once the output settles", () => {
  const p = new LoginOutputParser({ cues: CUES, settleMs: 50 });
  p.feed("Open: https://example.com/login?x=1", 1000);
  assert.equal(p.state().url, null);
  assert.equal(p.settle(1020).url, null, "still inside the settle window");
  assert.equal(p.settle(1060).url, "https://example.com/login?x=1");
});

test("worker.parser: device codes, repeated prompt lines, prompts that scroll away, and failure cues", () => {
  const p = new LoginOutputParser({ cues: CUES, settleMs: 50 });
  p.feed("Enter this one-time code: ABCD-1234\nEnter this one-time code: ABCD-1234\n", 1000);
  assert.equal(p.state().userCode, "ABCD-1234");
  p.feed("Paste code here if prompted: ", 1010);
  assert.equal(p.state().prompt, null, "unfinished line waits for settle");
  assert.equal(p.settle(1100).prompt?.id, "code");
  assert.equal(p.settle(1200).prompt?.id, "code", "repeated evaluation of the same prompt is not a change");
  p.feed("\nAuthenticating…\n", 1300);
  assert.equal(p.state().prompt, null, "output after the prompt withdraws it");
  p.feed("Login failed: invalid code\nPaste code here if prompted: ", 1400);
  assert.equal(p.state().failure, 0);
  assert.equal(p.settle(1500).prompt?.id, "code", "the prompt is asked again");
});

test("worker.parser: a failure cue fires again after the prompt is answered; a code inside a URL is never a device code; split escape sequences do not leave residue", () => {
  const p = new LoginOutputParser({ cues: CUES, settleMs: 50 });
  p.feed("Login failed: invalid code\nPaste code here if prompted: ", 1000);
  assert.equal(p.settle(1100).failure, 0);
  p.consumePrompt();
  assert.equal(p.state().failure, null);
  assert.equal(p.state().prompt, null);
  p.feed("\nLogin failed: invalid code\nPaste code here if prompted: ", 1200);
  assert.equal(p.settle(1300).failure, 0, "the second rejection is reported again");
  // a URL path that looks like a code is not a device code; a real one is
  p.feed("Open https://auth.example.com/device/enter-code/ABCD-1234 now\n", 1400);
  assert.equal(p.state().userCode, null);
  p.feed("Enter this one-time code: WXYZ-9876\n", 1500);
  assert.equal(p.state().userCode, "WXYZ-9876");
  // an escape sequence split across two chunks is cleaned whole
  const q = new LoginOutputParser({ cues: CUES, settleMs: 50 });
  q.feed("\u001b[3", 2000);
  q.feed("2mPaste code here if prompted: \u001b[0m", 2010);
  assert.equal(q.settle(2100).prompt?.id, "code", "no `[32m` residue on the prompt line");
  assert.equal(cleanTerminalText("https://x.example/a?s=1\u001b[2;1HPress enter"), "https://x.example/a?s=1 Press enter", "a cursor move separates TUI fragments");
});

function cliCues(harness: string, methodId: string): LoginCliSpec["cues"] {
  const method = recipeFor(harness)?.loginFlow.methods.find((candidate) => candidate.id === methodId);
  assert.ok(method?.run.mode === "cli", `${harness}/${methodId} is a CLI method`);
  return method.run.cli.cues;
}

function userCodeOf(cues: LoginCliSpec["cues"], chunks: string[]): string | null {
  const parser = new LoginOutputParser({ cues, settleMs: 50 });
  for (const [index, chunk] of chunks.entries()) parser.feed(chunk, index);
  return parser.settle(chunks.length + 1000).userCode;
}

const USER_CODE_METHODS: Array<[string, string]> = [["codex", "codex-device"], ["grok", "grok-cli"], ["kimi", "kimi-cli"], ["muse", "muse-device"]];
const GENERIC_USER_CODE_METHODS = USER_CODE_METHODS.filter(([harness]) => harness !== "muse");

test("worker.parser: real `codex login --device-auth` output yields the one-time code and the link in every chunk layout", () => {
  const cues = cliCues("codex", "codex-device");
  const variants: Array<[string, string, "\n" | "\r\n"]> = [
    ["pipe", codexDeviceAuthOutput("\n"), "\n"],
    ["pty", codexDeviceAuthOutput("\r\n"), "\r\n"],
    ["uncolored", withoutColor(codexDeviceAuthOutput("\n")), "\n"],
    ["uncolored pty", withoutColor(codexDeviceAuthOutput("\r\n")), "\r\n"],
  ];
  for (const [variant, output, eol] of variants) {
    const cueLine = variant.startsWith("uncolored") ? withoutColor(CODEX_DEVICE_CUE_LINE) : CODEX_DEVICE_CUE_LINE;
    const cueLineEnd = output.indexOf(cueLine) + cueLine.length;
    const codeStart = output.indexOf(CODEX_DEVICE_CODE);
    const cutAt = (index: number) => [output.slice(0, index), output.slice(index)];
    const layouts: Array<[string, string[]]> = [
      ["one write", [output]],
      ["byte by byte", [...output]],
      ["line by line", output.split(/(?<=\n)/)],
      ["cut before the line break", cutAt(cueLineEnd)],
      ["cut inside the line break", cutAt(cueLineEnd + 1)],
      ["cut after the line break", cutAt(cueLineEnd + eol.length)],
      ["cut inside the indentation", cutAt(cueLineEnd + eol.length + 2)],
      ["cut inside the escape before the code", cutAt(codeStart - 2)],
      ["cut inside the code", cutAt(codeStart + 6)],
      ["cut right after the code", cutAt(codeStart + CODEX_DEVICE_CODE.length)],
    ];
    for (const [layout, chunks] of layouts) {
      const parser = new LoginOutputParser({ cues, settleMs: 50 });
      for (const [index, chunk] of chunks.entries()) {
        const seen = parser.feed(chunk, index).userCode;
        assert.ok(seen === null || seen === CODEX_DEVICE_CODE, `${variant} / ${layout}: partial code ${seen}`);
      }
      assert.equal(parser.state().userCode, CODEX_DEVICE_CODE, `${variant} / ${layout}`);
      assert.equal(parser.state().url, CODEX_DEVICE_URL, `${variant} / ${layout}`);
      assert.equal(parser.state().prompt, null, `${variant} / ${layout}: the code step is not an input prompt`);
      assert.equal(parser.state().failure, null, `${variant} / ${layout}`);
    }
  }
  assert.deepEqual(splitAfterCueLine(codexDeviceAuthOutput("\r\n"), "\r\n").map((part) => part.includes(CODEX_DEVICE_CODE)), [false, true]);
  assert.equal(userCodeOf(cues, splitAfterCueLine(codexDeviceAuthOutput("\r\n"), "\r\n")), CODEX_DEVICE_CODE);
});

test("worker.parser: every code length Codex can print (4-6 + 4-6) is read off the line after the cue", () => {
  const cues = cliCues("codex", "codex-device");
  for (const code of ["ABCD-1234", "OJH8-1GO72", "ABCDE-1234", "ABCDEF-123456", "1234-5678", "A1B2-C3D4E5"]) {
    for (const eol of ["\n", "\r\n"] as const) {
      assert.equal(userCodeOf(cues, [codexDeviceAuthOutput(eol, code)]), code, `whole ${JSON.stringify(eol)}`);
      assert.equal(userCodeOf(cues, splitAfterCueLine(codexDeviceAuthOutput(eol, code), eol)), code, `split ${JSON.stringify(eol)}`);
    }
  }
  for (const malformed of ["ABC-1234", "ABCD-123", "ABCDEFG-1234", "ABCD-1234567", "ABCD1234", "ABCD_1234"]) {
    assert.equal(userCodeOf(cues, [codexDeviceAuthOutput("\n", malformed)]), null, malformed);
  }
});

test("worker.parser: single-line device codes still match for every recipe that reads one", () => {
  const methods = Object.entries(ACCOUNT_RECIPES).flatMap(([harness, recipe]) => recipe.loginFlow.methods.flatMap((method) => (method.run.mode === "cli" && method.run.cli.cues.userCode ? [[harness, method.id]] : [])));
  assert.deepEqual(methods.sort(), [...USER_CODE_METHODS].sort(), "every CLI method that reads a device code is covered here");
  for (const [harness, methodId] of GENERIC_USER_CODE_METHODS) {
    const cues = cliCues(harness, methodId);
    const lines: Array<[string, string]> = [
      ["Enter code: ABCD-1234", "ABCD-1234"],
      ["Your one-time code is ABCD-1234", "ABCD-1234"],
      ["Enter this one-time code: WXYZ-9876", "WXYZ-9876"],
      ["First copy your one-time code: 1A2B-3C4D", "1A2B-3C4D"],
      ["Enter the code ABCD-1234.", "ABCD-1234"],
      ["Use code \u001b[1mABCDE-12345\u001b[0m to sign in", "ABCDE-12345"],
      ["Enter the code shown as xxxx-xxxx: ABCD-1234", "ABCD-1234"],
      ["Run `codex login --device-auth`, then enter code ABCD-1234", "ABCD-1234"],
    ];
    for (const [line, code] of lines) {
      assert.equal(userCodeOf(cues, [`${line}\n`]), code, `${methodId}: ${line}`);
      assert.equal(userCodeOf(cues, [`${line}\r\n`]), code, `${methodId} crlf: ${line}`);
      assert.equal(userCodeOf(cues, [line]), code, `${methodId} unterminated: ${line}`);
      assert.equal(userCodeOf(cues, [...`${line}\n`]), code, `${methodId} byte by byte: ${line}`);
    }
    assert.equal(userCodeOf(cues, ["Enter this code in your browser:\n", "\n", "  ABCD-1234\n"]), "ABCD-1234", `${methodId}: one blank line between cue and code`);
  }
  const muse = cliCues("muse", "muse-device");
  assert.equal(userCodeOf(muse, ["and enter this code: ABCD-EFGH\n"]), "ABCD-EFGH");
  assert.equal(userCodeOf(muse, ["Open this page to sign in:\n  https://auth.meta.com/oauth/device/?code=ABCD-EFGH\nconfirm this code matches:\n  ABCD-EFGH\n\nWaiting for approval…"]), "ABCD-EFGH");
  assert.equal(userCodeOf(muse, ["Open this page to sign in:\n  https://auth.meta.com/oauth/device/?code=ABCD-EFGH\nconfirm this code matches:\n", "  ABCD-EFGH\n", "\nWaiting for approval…"]), "ABCD-EFGH", "the code line arrives in its own write");
  assert.equal(userCodeOf(muse, ["Open this page to sign in:\n  https://auth.meta.com/oauth/device/?code=ABCD-EFGH\n"]), null, "the code inside the link is not the device code");
});

test("worker.parser: nothing but a device code is ever read as one", () => {
  const notCodes = [
    "codex-cli 0.156.1\n",
    "Welcome to Codex [v0.156.1]\nOpenAI's command-line coding agent\n",
    "2. Enter this one-time code (expires in 15 minutes)\n",
    "2. Enter this one-time code (expires in 15 minutes)\n\nContinue only if you started this login in Codex. If a website or another person gave you this code, cancel.\n",
    "Run `codex login --device-auth` to enter a one-time code\n",
    "Enter a model code: gpt-5, gpt-5-codex, GPT-5-CODEX or o4-mini\n",
    "Enter your code at https://auth.openai.com/codex/device/ABCD-1234\n",
    "Enter the code at\n   https://auth.openai.com/ABCD-1234\n",
    "error code 550E8400-E29B-41D4-A716-446655440000\n",
    "error code: req_ABCD-1234\n",
    "Enter the code before 2026-12-07 or by 12:30-13:45\n",
    "Enter code ABCD-1234-WXYZ\n",
    "Your code is abcd-1234\n",
    "Enter this one-time code\n   device-auth\n",
    "Enter this one-time code\n   HTTP-1234 Bad Request\n",
    "Login failed: invalid code\nHTTP-5000: upstream said no\n",
    "Enter this one-time code\n\n\n   ABCD-1234\n",
    "Enter this one-time code\nfirst open the page\n   ABCD-1234\n",
    "Welcome\n   ABCD-1234\n",
    "ABCD-1234\n",
  ];
  for (const [harness, methodId] of USER_CODE_METHODS) {
    const cues = cliCues(harness, methodId);
    for (const text of notCodes) {
      for (const chunks of [[text], [...text], text.split(/(?<=\n)/), [text.replace(/\n/g, "\r\n")]]) {
        assert.equal(userCodeOf(cues, chunks), null, `${methodId}: ${JSON.stringify(text)}`);
      }
    }
  }
});

test("worker.parser: a reissued device code replaces the first; a repeated one is not a change", () => {
  const cues = cliCues("codex", "codex-device");
  const parser = new LoginOutputParser({ cues, settleMs: 50 });
  const [head, codeAndRest] = splitAfterCueLine(codexDeviceAuthOutput("\r\n"), "\r\n");
  parser.feed(head, 0);
  assert.equal(parser.state().userCode, null, "the cue line alone carries no code");
  const first = parser.feed(codeAndRest, 1);
  assert.equal(first.userCode, CODEX_DEVICE_CODE);
  assert.equal(parser.feed("Still waiting for you to approve the sign-in…\r\n", 2), first, "unrelated output after the code changes nothing");
  assert.equal(parser.feed(codexDeviceAuthOutput("\r\n"), 3), first, "the same code printed again changes nothing");
  assert.equal(parser.feed(codexDeviceAuthOutput("\r\n", "WXYZ-98765"), 4).userCode, "WXYZ-98765", "a new code replaces the old one");
  const [, onlyTheNewCode] = splitAfterCueLine(codexDeviceAuthOutput("\n", "QRST-4321"), "\n");
  parser.feed("2. Enter this one-time code (expires in 15 minutes)\n", 5);
  assert.equal(parser.feed(onlyTheNewCode, 6).userCode, "QRST-4321", "a reissue split across writes is read too");
});

test("worker.parser: buffers are bounded and a masked secret never survives in the tail", () => {
  const p = new LoginOutputParser({ cues: CUES, settleMs: 50, maxTailChars: 2000 });
  p.feed("x".repeat(100_000), 1000);
  assert.ok(p.tailChars <= 8192, `pending bounded: ${p.tailChars}`);
  let fed = 100_000;
  for (let i = 0; i < 200; i += 1) {
    const line = `line ${i} ${"y".repeat(100)}\n`;
    fed += line.length;
    p.feed(line, 1001 + i);
  }
  assert.ok(p.tailChars <= 2000 + 8192, `tail bounded: ${p.tailChars}`);
  assert.equal(p.bytesSeen, fed);
  const secret = "SENTINEL-SECRET-VALUE-0001";
  p.mask(secret);
  p.feed(`Paste your API key here: ${secret}\nAuthenticating ${secret}…\n`, 2000);
  // The parser exposes no text, by design; the only string-bearing surface
  // is the prompt descriptor, which is static recipe data.
  const exposed = JSON.stringify(p.state());
  assert.doesNotMatch(exposed, /SENTINEL/);
});

test("worker.node-pty: the prebuilt spawn-helper's execute bit is repaired when npm stripped it (posix_spawnp failed otherwise)", () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-v2-pty-helper-"));
  try {
    const helper = join(dir, "prebuilds", `${process.platform}-${process.arch}`, "spawn-helper");
    mkdirSync(dirname(helper), { recursive: true });
    mkdirSync(join(dir, "lib"), { recursive: true });
    writeFileSync(helper, "#!/bin/sh\n");
    chmodSync(helper, 0o644);
    ensurePtySpawnHelperExecutable(() => join(dir, "lib", "index.js"));
    assert.equal(statSync(helper).mode & 0o111, 0o111);
    // absent helper / bad resolver: silent no-op
    ensurePtySpawnHelperExecutable(() => join(dir, "nope", "index.js"));
    ensurePtySpawnHelperExecutable(() => {
      throw new Error("not installed");
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("worker.node-pty: a REAL pseudo-terminal drives the fake CLI end to end (ANSI redraw + URL + prompt + hidden input + credential + exit)", { skip: process.platform === "win32" }, async () => {
  const spawner = await loadNodePtySpawner();
  if (!spawner) {
    // node-pty is optional; the pipe backend covers the parser. Report, do not fail.
    console.log("node-pty not installed — real PTY path not exercised here");
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), "hb-v2-login-pty-"));
  const events: LoginWorkerEvent[] = [];
  try {
    const worker = new LoginWorker({
      spawner,
      launch: {
        command: process.execPath,
        args: [FAKE_CLI],
        cwd: dir,
        env: { ...(process.env as Record<string, string>), CODEX_HOME: join(dir, "home"), FAKE_LOGIN_HOME_ENV: "CODEX_HOME", FAKE_CLI_URL: "https://example.com/auth?x=1", FAKE_CLI_ANSI: "1", FAKE_CLI_PROMPT: "code", FAKE_CLI_EXPECT: "good-code", FAKE_CLI_ECHO: "1", FAKE_LOGIN_CONTENT: '{"tokens":"pty"}' },
      },
      cues: CUES,
      now: Date.now,
      onEvent: (e) => events.push(e),
      killGraceMs: 500,
      settleMs: 60,
    });
    worker.start();
    await waitFor(() => events.find((e) => e.kind === "url") ?? null, "url over pty", 8000);
    await waitFor(() => events.find((e) => e.kind === "prompt" && e.field?.id === "code") ?? null, "prompt over pty", 8000);
    worker.submit("good-code", true);
    await waitFor(() => events.find((e) => e.kind === "exit") ?? null, "exit over pty", 8000);
    assert.equal(readFileSync(join(dir, "home", "auth.json"), "utf8"), '{"tokens":"pty"}');
    assert.equal(worker.status().backend, "pty");
    assert.doesNotMatch(JSON.stringify(events), /good-code/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("worker.node-pty: the optional backend loads when installed, and its absence is a typed null (never tmux)", async () => {
  const missing = await loadNodePtySpawner(async () => {
    throw new Error("Cannot find module 'node-pty'");
  });
  assert.equal(missing, null);
  const bogus = await loadNodePtySpawner(async () => ({ notSpawn: true }));
  assert.equal(bogus, null);
  const real = await loadNodePtySpawner();
  if (real) assert.equal(real.kind, "pty");
});

function pipeWorker(dir: string, env: Record<string, string>, onEvent: (e: LoginWorkerEvent) => void, settleMs = 60): LoginWorker {
  return new LoginWorker({
    spawner: pipeSpawner(),
    launch: { command: process.execPath, args: [FAKE_CLI], cwd: dir, env: { ...(process.env as Record<string, string>), CODEX_HOME: join(dir, "home"), ...env } },
    cues: CUES,
    now: Date.now,
    onEvent,
    killGraceMs: 500,
    settleMs,
  });
}

test("worker.pipe: fake CLI → url (split, ANSI) → prompt → wrong input re-prompts → right input writes the credential → exit; events are typed only", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-v2-login-worker-"));
  const events: LoginWorkerEvent[] = [];
  try {
    const worker = pipeWorker(dir, {
      FAKE_CLI_URL: "https://auth.openai.com/oauth/authorize?client_id=app&state=abc",
      FAKE_CLI_SPLIT_URL: "1",
      FAKE_CLI_ANSI: "1",
      FAKE_CLI_PROMPT: "code",
      FAKE_CLI_EXPECT: "good-code",
      FAKE_CLI_ECHO: "1",
      FAKE_LOGIN_HOME_ENV: "CODEX_HOME",
      FAKE_LOGIN_FILE: "auth.json",
      FAKE_LOGIN_CONTENT: '{"tokens":"fresh"}',
    }, (e) => events.push(e));
    worker.start();
    assert.ok(worker.pid > 0);
    await waitFor(() => events.find((e) => e.kind === "url") ?? null, "url event", 5000);
    const urlEvent = events.find((e) => e.kind === "url") as Extract<LoginWorkerEvent, { kind: "url" }>;
    assert.equal(urlEvent.url, "https://auth.openai.com/oauth/authorize?client_id=app&state=abc", "chunk-split URL rejoined");
    await waitFor(() => events.find((e) => e.kind === "prompt" && e.field?.id === "code") ?? null, "prompt", 5000);
    worker.submit("wrong-code", true);
    await waitFor(() => events.find((e) => e.kind === "failure") ?? null, "failure cue", 5000);
    await waitFor(() => events.filter((e) => e.kind === "prompt" && e.field?.id === "code").length >= 2 ? true : null, "re-prompt", 5000);
    worker.submit("good-code", true);
    await waitFor(() => events.find((e) => e.kind === "exit") ?? null, "exit", 5000);
    assert.equal(readFileSync(join(dir, "home", "auth.json"), "utf8"), '{"tokens":"fresh"}');
    assert.equal(worker.isAlive, false);
    const status = worker.status();
    assert.equal(status.backend, "pipe");
    assert.ok(status.bytesSeen > 0);
    assert.deepEqual(Object.keys(status).sort(), ["alive", "backend", "bytesSeen", "exitedAt", "lastOutputAt", "pid", "recognized", "startedAt"]);
    assert.doesNotMatch(JSON.stringify(events), /wrong-code|good-code/, "typed events carry no input");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("worker.pipe + worker.node-pty: real `codex login --device-auth` output written in separate chunks emits one user_code event with the whole code", { skip: process.platform === "win32" }, async () => {
  const pty = await loadNodePtySpawner();
  if (!pty) console.log("node-pty not installed — real PTY path not exercised here");
  for (const spawner of [pipeSpawner(), ...(pty ? [pty] : [])]) {
    for (const eol of ["\n", "\r\n"] as const) {
      const dir = mkdtempSync(join(tmpdir(), "hb-v2-login-device-"));
      const events: LoginWorkerEvent[] = [];
      const worker = new LoginWorker({
        spawner,
        launch: {
          command: process.execPath,
          args: [FAKE_CLI],
          cwd: dir,
          env: { ...(process.env as Record<string, string>), CODEX_HOME: join(dir, "home"), FAKE_LOGIN_HOME_ENV: "CODEX_HOME", FAKE_CLI_CHUNKS: JSON.stringify(splitAfterCueLine(codexDeviceAuthOutput(eol), eol)), FAKE_CLI_HANG: "1" },
        },
        cues: cliCues("codex", "codex-device"),
        now: Date.now,
        onEvent: (e) => events.push(e),
        killGraceMs: 500,
        settleMs: 20,
      });
      try {
        worker.start();
        const label = `${spawner.kind} ${JSON.stringify(eol)}`;
        await waitFor(() => events.find((e) => e.kind === "user_code") ?? null, `user_code over ${label}`, 8000);
        assert.deepEqual(events.filter((e) => e.kind === "user_code"), [{ kind: "user_code", code: CODEX_DEVICE_CODE }], label);
        assert.deepEqual(events.filter((e) => e.kind === "url"), [{ kind: "url", url: CODEX_DEVICE_URL }], label);
        assert.deepEqual(events.filter((e) => e.kind === "prompt" || e.kind === "failure"), [], label);
        assert.deepEqual(worker.status().recognized, { url: true, userCode: true, prompt: null }, label);
      } finally {
        await worker.kill();
        rmSync(dir, { recursive: true, force: true });
      }
    }
  }
});

test("worker.pipe: kill() terminates a hanging CLI (whole group) and reports a signalled exit", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-v2-login-worker-"));
  const events: LoginWorkerEvent[] = [];
  try {
    const worker = pipeWorker(dir, { FAKE_CLI_URL: "https://example.com/x", FAKE_CLI_HANG: "1", FAKE_LOGIN_HOME_ENV: "CODEX_HOME" }, (e) => events.push(e));
    worker.start();
    await waitFor(() => events.find((e) => e.kind === "url") ?? null, "url", 5000);
    const pid = worker.pid;
    await worker.kill();
    assert.equal(worker.isAlive, false);
    assert.throws(() => process.kill(pid, 0), "the process is gone");
    assert.ok(events.some((e) => e.kind === "exit"));
    assert.equal(existsSync(join(dir, "home", "auth.json")), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("worker.pipe: a missing CLI is a typed spawn_error, not a hang", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hb-v2-login-worker-"));
  const events: LoginWorkerEvent[] = [];
  try {
    const worker = new LoginWorker({
      spawner: pipeSpawner(),
      launch: { command: join(dir, "definitely-not-a-cli"), args: [], cwd: dir, env: {} },
      cues: CUES,
      now: Date.now,
      onEvent: (e) => events.push(e),
    });
    worker.start();
    await waitFor(() => events.find((e) => e.kind === "spawn_error") ?? null, "spawn error", 5000);
    assert.equal(worker.isAlive, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
