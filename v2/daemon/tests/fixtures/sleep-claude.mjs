#!/usr/bin/env node
import { appendFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";

const sessionId = randomUUID();
let inited = false;

function emit(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function log(text) {
  if (!process.env.SLEEP_CLAUDE_LOG) return;
  appendFileSync(process.env.SLEEP_CLAUDE_LOG, `${JSON.stringify({ text })}\n`);
}

function waitForFile(file, fn) {
  if (!file || existsSync(file)) {
    fn();
    return;
  }
  const timer = setInterval(() => {
    if (existsSync(file)) {
      clearInterval(timer);
      fn();
    }
  }, 15);
}

const rl = createInterface({ input: process.stdin });
rl.on("line", (raw) => {
  const line = String(raw).trim();
  if (!line) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  if (msg?.type !== "user") return;
  const text = String(msg.message?.content?.[0]?.text ?? "");
  log(text);
  if (!inited) {
    inited = true;
    emit({ type: "system", subtype: "init", session_id: sessionId, cwd: process.cwd() });
  }
  if (text.includes("@claude-sleep-conn-loss")) {
    waitForFile(process.env.SLEEP_CLAUDE_FAIL_TRIGGER, () => {
      emit({
        type: "result",
        subtype: "error_during_execution",
        is_error: true,
        result: "API Error: Connection error (ECONNRESET)",
        session_id: sessionId,
      });
    });
    return;
  }
  emit({ type: "assistant", message: { role: "assistant", model: "claude-sonnet-4-6", content: [{ type: "text", text: `ok:${text}` }] } });
  emit({ type: "result", subtype: "success", is_error: false, result: `ok:${text}`, session_id: sessionId });
});
