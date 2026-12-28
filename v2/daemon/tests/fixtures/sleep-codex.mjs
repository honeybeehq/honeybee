#!/usr/bin/env node
import { appendFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";

function emit(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function log(method, params) {
  if (!process.env.SLEEP_CODEX_LOG) return;
  appendFileSync(process.env.SLEEP_CODEX_LOG, `${JSON.stringify({ method, params })}\n`);
}

let threadId = null;
let currentTurnId = null;
let threadSystemError = false;
let turnCount = 0;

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
  if (!msg || typeof msg.method !== "string") return;
  log(msg.method, msg.params ?? null);
  switch (msg.method) {
    case "initialize":
      emit({ jsonrpc: "2.0", id: msg.id, result: { userAgent: "sleep-codex/0" } });
      return;
    case "initialized":
      return;
    case "thread/start":
      threadId = randomUUID();
      emit({ jsonrpc: "2.0", id: msg.id, result: { thread: { id: threadId, cwd: msg.params?.cwd ?? null, status: { type: "idle" } } } });
      return;
    case "thread/resume":
      threadId = String(msg.params?.threadId ?? randomUUID());
      emit({ jsonrpc: "2.0", id: msg.id, result: { thread: { id: threadId, cwd: msg.params?.cwd ?? null, status: { type: "idle" } } } });
      return;
    case "turn/start": {
      if (threadSystemError) {
        emit({ jsonrpc: "2.0", id: msg.id, error: { code: -32600, message: "thread is in systemError" } });
        return;
      }
      turnCount += 1;
      const text = String(msg.params?.input?.[0]?.text ?? "");
      const turnId = `turn-${turnCount}-${randomUUID().slice(0, 8)}`;
      currentTurnId = turnId;
      emit({ jsonrpc: "2.0", id: msg.id, result: { turn: { id: turnId } } });
      emit({ jsonrpc: "2.0", method: "turn/started", params: { threadId, turn: { id: turnId } } });
      const failTrigger = process.env.SLEEP_CODEX_FAIL_TRIGGER;
      const failOnce = process.env.SLEEP_CODEX_FAIL_ONCE_MARKER;
      const alwaysFail = text.includes("@sleep-fail-always");
      const failNoWork = text.includes("@sleep-fail-nowork") && (!failOnce || existsSync(failOnce));
      if (alwaysFail || failNoWork) {
        const trigger = alwaysFail && process.env.SLEEP_CODEX_FAIL2_TRIGGER && existsSync(failTrigger)
          ? process.env.SLEEP_CODEX_FAIL2_TRIGGER
          : failTrigger;
        waitForFile(trigger, () => {
          const err = { message: "workspace routing discovery failed" };
          threadSystemError = true;
          currentTurnId = null;
          emit({ jsonrpc: "2.0", method: "error", params: { threadId, turnId, error: { message: "Reconnecting... 5/5" }, willRetry: true } });
          emit({ jsonrpc: "2.0", method: "error", params: { threadId, turnId, error: err, willRetry: false } });
          emit({ jsonrpc: "2.0", method: "thread/status/changed", params: { threadId, status: { type: "systemError" } } });
          emit({ jsonrpc: "2.0", method: "turn/completed", params: { threadId, turn: { id: turnId, status: "failed", error: err }, willRetry: false } });
        });
        return;
      }
      if (text.includes("@sleep-fail-after-tool")) {
        emit({ jsonrpc: "2.0", method: "item/started", params: { threadId, item: { id: "cmd-1", type: "commandExecution", command: "echo hi" } } });
        waitForFile(failTrigger, () => {
          const err = { message: "workspace routing discovery failed" };
          threadSystemError = true;
          currentTurnId = null;
          emit({ jsonrpc: "2.0", method: "error", params: { threadId, turnId, error: err, willRetry: false } });
          emit({ jsonrpc: "2.0", method: "thread/status/changed", params: { threadId, status: { type: "systemError" } } });
          emit({ jsonrpc: "2.0", method: "turn/completed", params: { threadId, turn: { id: turnId, status: "failed", error: err }, willRetry: false } });
        });
        return;
      }
      if (text.includes("@sleep-earlier-then-provider-err")) {
        waitForFile(process.env.SLEEP_CODEX_ACT_TRIGGER, () => {
          emit({ jsonrpc: "2.0", method: "item/started", params: { threadId, item: { id: "msg-1", type: "agentMessage" } } });
          emit({ jsonrpc: "2.0", method: "item/agentMessage/delta", params: { threadId, delta: "working after wake" } });
          waitForFile(failTrigger, () => {
            const err = { message: '{"detail":"Bad Request"}' };
            threadSystemError = true;
            currentTurnId = null;
            emit({ jsonrpc: "2.0", method: "error", params: { threadId, turnId, error: err, willRetry: false } });
            emit({ jsonrpc: "2.0", method: "thread/status/changed", params: { threadId, status: { type: "systemError" } } });
            emit({ jsonrpc: "2.0", method: "turn/completed", params: { threadId, turn: { id: turnId, status: "failed", error: err }, willRetry: false } });
          });
        });
        return;
      }
      if (text.includes("@hold-turn")) {
        waitForFile(process.env.SLEEP_CODEX_DONE_TRIGGER, () => {
          currentTurnId = null;
          emit({ jsonrpc: "2.0", method: "item/completed", params: { threadId, item: { id: randomUUID(), type: "agentMessage", text: "held turn done" } } });
          emit({ jsonrpc: "2.0", method: "turn/completed", params: { threadId, turn: { id: turnId, status: "completed" } } });
        });
        return;
      }
      setTimeout(() => {
        currentTurnId = null;
        emit({ jsonrpc: "2.0", method: "item/completed", params: { threadId, item: { id: randomUUID(), type: "agentMessage", text: `ok:${text}` } } });
        emit({ jsonrpc: "2.0", method: "turn/completed", params: { threadId, turn: { id: turnId, status: "completed" } } });
      }, 20);
      return;
    }
    case "turn/steer":
      emit({ jsonrpc: "2.0", id: msg.id, result: { turn: { id: currentTurnId } } });
      return;
    case "turn/interrupt":
      emit({ jsonrpc: "2.0", id: msg.id, result: {} });
      return;
    default:
      if (msg.id !== undefined) emit({ jsonrpc: "2.0", id: msg.id, result: {} });
  }
});
