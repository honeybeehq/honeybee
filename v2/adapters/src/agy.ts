import {
  asObject,
  bootedToIdle,
  isAuthNeededMessage,
  isResourceBlockedMessage,
  nonEmptyString,
  parseJsonLine,
  successfulTurnClears,
  toNumber as finiteNumber,
  type AdapterSignal,
  type EncodeContext,
  type HarnessAdapter,
  type InterruptContext,
  type TurnStop,
} from "./types.ts";
import {
  projectorCheckpoint, checkpointRecord, checkpointEntries, checkpointNullable,
  checkpointString, checkpointStrings, checkpointBoolean, checkpointNumber,
  type TranscriptFamily, type TranscriptProjectedEvent, type TranscriptProjector, type TranscriptTokenUsage,
} from "./transcript.ts";
import { createGrokProjector, isGrokCheckpointState, type GrokCheckpointState } from "./grok.ts";

export const AGY_ACP_SUBCOMMAND = "acp";
export const AGY_AUTH_METHOD_ENV = "HIVE_AGY_AUTH_METHOD";
export const AGY_GEMINI_DIR_ENV = "HIVE_AGY_GEMINI_DIR";
export const AGY_GEMINI_DIR_FLAG = "--gemini-dir";

export interface AgyAcpOptions {
  cwd: string;
  model?: string;
  effort?: string;
  mode?: string;
  allowPermissions: boolean;
  authMethodId?: string;
  resumeSessionId?: string;
  systemPromptAppend?: string;
}

export interface AgySpawnPlan {
  argv: string[];
  model?: string;
  effort?: string;
  mode?: string;
  allowPermissions: boolean;
  mcpConfigFiles?: string[];
  appendSystemPrompts?: string[];
}

const AGY_PRINT_ONLY_VALUE_FLAGS = new Set(["--input-format", "--output-format", "--print-timeout", "--conversation", "--json-schema", "--project", "--settings"]);
const AGY_PRINT_ONLY_BOOLEAN_FLAGS = new Set(["--print", "--prompt", "-p", "--continue", "-c", "--new-project", "--remote-agent", "--remote-control", "--disable-slash-commands"]);
const AGY_ACP_VALUE_FLAGS = new Set(["--add-dir", "--agent", "--log-file", "--cli_log_file", "--gemini-dir", "--gemini_dir", "--app-data-dir", "--app_data_dir", "--cli_dir_name", "--cloud_code_endpoint", "--ide-mcp-port", "--ide_mcp_port", "--override_user_agent_name"]);

export const AGY_APPEND_SYSTEM_PROMPT_FLAG = "--append-system-prompt";

export function agyAdvertisesSystemPromptAppend(initializeResult: unknown): boolean {
  const result = asObject(initializeResult);
  const meta = asObject(asObject(result?.agentCapabilities)?._meta) ?? asObject(result?._meta);
  return asObject(asObject(meta?.antigravity)?.systemPrompt)?.append === true;
}

function flagParts(arg: string): { flag: string; inline?: string } {
  const eq = arg.startsWith("--") ? arg.indexOf("=") : -1;
  return eq === -1 ? { flag: arg } : { flag: arg.slice(0, eq), inline: arg.slice(eq + 1) };
}

export function agySpawnPlan(args: readonly string[]): AgySpawnPlan {
  let model: string | undefined;
  let effort: string | undefined;
  let mode: string | undefined;
  const allowPermissions = args.includes("--dangerously-skip-permissions");
  const mcpConfigFiles: string[] = [];
  const appendSystemPrompts: string[] = [];
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    const { flag, inline } = flagParts(arg);
    const value = (): string => {
      if (inline !== undefined) return inline;
      const next = args[i + 1];
      if (next === undefined) throw new Error(`agy ${flag} requires a value`);
      i += 1;
      return next;
    };
    if (arg === AGY_ACP_SUBCOMMAND) continue;
    else if (flag === "--model") model = value();
    else if (flag === "--effort") effort = value();
    else if (flag === "--mode") mode = value();
    else if (flag === "--mcp-config") mcpConfigFiles.push(value());
    else if (flag === AGY_APPEND_SYSTEM_PROMPT_FLAG) appendSystemPrompts.push(value());
    else if (arg === "--dangerously-skip-permissions") continue;
    else if (AGY_PRINT_ONLY_VALUE_FLAGS.has(flag)) value();
    else if (AGY_PRINT_ONLY_BOOLEAN_FLAGS.has(flag)) continue;
    else if (AGY_ACP_VALUE_FLAGS.has(flag) && inline === undefined && args[i + 1] !== undefined) rest.push(arg, args[++i]!);
    else rest.push(arg);
  }
  return {
    argv: [AGY_ACP_SUBCOMMAND, ...rest],
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
    ...(mode ? { mode } : {}),
    allowPermissions,
    ...(mcpConfigFiles.length > 0 ? { mcpConfigFiles } : {}),
    ...(appendSystemPrompts.length > 0 ? { appendSystemPrompts } : {}),
  };
}

const AGY_ACP_INITIALIZE_ID = 1;
const AGY_ACP_AUTHENTICATE_ID = 2;
const AGY_ACP_SETUP_ID = 3;
export const AGY_ACP_PROMPT_ID_BASE = 1000;
const AGY_ACP_METHOD_NOT_FOUND = -32601;
const AGY_ACP_CONFIG_PREFIX = "agy:config:";

type AgyAcpConfigStep = "model" | "thought_level" | "mode";

function acpRequest(id: string | number, method: string, params: unknown): string {
  return JSON.stringify({ jsonrpc: "2.0", id, method, params });
}

function acpFailure(message: string, startup: boolean): AdapterSignal[] {
  const flag = isAuthNeededMessage(message) ? "auth_needed"
    : isResourceBlockedMessage(message) ? "resource_blocked" : startup ? "spawn_failed" : undefined;
  return flag ? [{ kind: "flag", flag, action: "set", detail: message.slice(0, 500) }] : [];
}

const AGY_KNOWN_STOP_REASONS = new Set(["end_turn", "max_tokens", "max_turn_requests", "cancelled"]);
const AGY_RATE_LIMIT_ERROR_CODES = new Set([429]);
const AGY_RATE_LIMIT_STATUSES = new Set(["RESOURCE_EXHAUSTED", "RATE_LIMIT_EXCEEDED", "QUOTA_EXHAUSTED"]);
const AGY_RESET_KEYS = ["resetsAt", "resetAt", "resetTime", "reset_time", "resets_at", "quotaResetTime", "quotaResetTimeStamp"];
const AGY_RETRY_DELAY_KEYS = ["retryDelay", "retry_delay", "retryAfter", "retry_after", "retryAfterSeconds"];

function epochMsOf(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return value >= 1e12 ? Math.round(value) : Math.round(value * 1000);
  if (typeof value !== "string" || value.trim().length === 0) return undefined;
  if (/^\d+(\.\d+)?$/.test(value.trim())) return epochMsOf(Number(value));
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function secondsOf(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
  if (typeof value !== "string") return undefined;
  const match = /^\s*(\d+(?:\.\d+)?)\s*s?\s*$/.exec(value);
  return match ? Number(match[1]) : undefined;
}

function agyStatedLimitTimes(...sources: unknown[]): { resetsAt?: number; retryAfterSeconds?: number } {
  const objects: Record<string, unknown>[] = [];
  const visit = (value: unknown, depth: number): void => {
    if (depth > 3) return;
    if (Array.isArray(value)) { for (const entry of value) visit(entry, depth + 1); return; }
    const object = asObject(value);
    if (!object) return;
    objects.push(object);
    for (const key of ["data", "details", "error", "_meta", "metadata", "quota"]) visit(object[key], depth + 1);
  };
  for (const source of sources) visit(source, 0);
  let resetsAt: number | undefined;
  let retryAfterSeconds: number | undefined;
  for (const object of objects) {
    for (const key of AGY_RESET_KEYS) resetsAt ??= epochMsOf(object[key]);
    for (const key of AGY_RETRY_DELAY_KEYS) retryAfterSeconds ??= secondsOf(object[key]);
  }
  return { ...(resetsAt !== undefined ? { resetsAt } : {}), ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}) };
}

const AGY_RATE_LIMIT_PHRASES: ReadonlyArray<RegExp> = [
  /rate[ _-]limit/, /resource[ _]exhausted/, /too many requests/, /\b429\b/, /quota[^.]{0,40}(exceeded|exhausted)/, /(exceeded|exhausted)[^.]{0,40}quota/, /usage limit/,
];

function agyRateLimitMatch(error: Record<string, unknown>, message: string): string | null {
  if (typeof error.code === "number" && AGY_RATE_LIMIT_ERROR_CODES.has(error.code)) return `error code ${error.code}`;
  const data = asObject(error.data);
  const statuses = [data?.status, data?.code, asObject(data?.error)?.status, data?.httpStatus, data?.statusCode];
  for (const status of statuses) {
    if (typeof status === "string" && AGY_RATE_LIMIT_STATUSES.has(status.toUpperCase())) return `error status ${status.toUpperCase()}`;
    if (status === 429) return "error status 429";
  }
  if (isAuthNeededMessage(message)) return null;
  const m = message.toLowerCase();
  for (const phrase of AGY_RATE_LIMIT_PHRASES) {
    const found = phrase.exec(m);
    if (found) return `error text "${found[0]}"`;
  }
  return null;
}

function agyRateLimited(stop: TurnStop): AdapterSignal[] {
  return [
    { kind: "flag", flag: "resource_blocked", action: "set", detail: `agy rate limited: ${stop.detail}`.slice(0, 500), ...(stop.resetsAt !== undefined ? { resetsAt: stop.resetsAt } : {}) },
    { kind: "turn_ended", stop },
  ];
}

const AGY_REPLY_ERROR_STATUSES = new Set([
  "CANCELLED", "UNKNOWN", "INVALID_ARGUMENT", "DEADLINE_EXCEEDED", "NOT_FOUND", "ALREADY_EXISTS", "PERMISSION_DENIED", "RESOURCE_EXHAUSTED",
  "FAILED_PRECONDITION", "ABORTED", "OUT_OF_RANGE", "UNIMPLEMENTED", "INTERNAL", "UNAVAILABLE", "DATA_LOSS", "UNAUTHENTICATED",
]);
const AGY_REPLY_ERROR_ENVELOPE = /^\u26a0\ufe0f?[ \t]*([A-Z][A-Z_]+) \(code (\d{3})\): ?([\s\S]*)$/u;
export const AGY_REPLY_ERROR_MAX_CHARS = 4000;

export function agyReplyErrorSignals(reply: string): AdapterSignal[] | null {
  const text = reply.trim();
  if (text.length === 0 || text.length > AGY_REPLY_ERROR_MAX_CHARS) return null;
  const match = AGY_REPLY_ERROR_ENVELOPE.exec(text);
  if (match && AGY_REPLY_ERROR_STATUSES.has(match[1]!)) {
    const status = match[1]!;
    const errorCode = Number(match[2]);
    const detail = text.slice(0, 500);
    if (status === "RESOURCE_EXHAUSTED" || errorCode === 429) {
      return agyRateLimited({ reason: "rate_limited", stopReason: "end_turn", errorCode, detail: `matched reply error ${status} (code ${errorCode}): ${match[3]!.trim()}`.slice(0, 500) });
    }
    const auth: AdapterSignal[] = status === "UNAUTHENTICATED" || isAuthNeededMessage(text) ? [{ kind: "flag", flag: "auth_needed", action: "set", detail }] : [];
    return [...auth, { kind: "turn_ended", stop: { reason: "provider_error", stopReason: "end_turn", errorCode, detail } }];
  }
  if (/^(?:\u26a0\ufe0f?[ \t]*|agent executor error:)/u.test(text) && isAuthNeededMessage(text)) {
    const detail = text.slice(0, 500);
    return [
      { kind: "flag", flag: "auth_needed", action: "set", detail },
      { kind: "turn_ended", stop: { reason: "provider_error", stopReason: "end_turn", detail } },
    ];
  }
  return null;
}

export function agyPromptEndSignals(row: Record<string, unknown>): AdapterSignal[] {
  const error = asObject(row.error) ?? ("error" in row ? { message: String(row.error) } : undefined);
  if (error) {
    const message = String(error.message ?? "agy ACP request failed");
    const errorCode = typeof error.code === "number" ? error.code : undefined;
    const base = { detail: message.slice(0, 500), ...(errorCode !== undefined ? { errorCode } : {}) };
    if (isAuthNeededMessage(message)) return [{ kind: "flag", flag: "auth_needed", action: "set", detail: message.slice(0, 500) }, { kind: "turn_ended" }];
    const match = agyRateLimitMatch(error, message);
    if (match) return agyRateLimited({ reason: "rate_limited", ...base, detail: `matched ${match}: ${message}`.slice(0, 500), ...agyStatedLimitTimes(error) });
    const blocked: AdapterSignal[] = isResourceBlockedMessage(message) ? [{ kind: "flag", flag: "resource_blocked", action: "set", detail: message.slice(0, 500) }] : [];
    return [...blocked, { kind: "turn_ended", stop: { reason: "unknown_stop_reason", ...base } }];
  }
  if (!("result" in row)) return [];
  const result = asObject(row.result);
  const stopReason = result?.stopReason;
  if (stopReason === "end_turn" || stopReason === undefined) return [...successfulTurnClears(), { kind: "turn_ended" }];
  if (typeof stopReason === "string" && AGY_KNOWN_STOP_REASONS.has(stopReason)) return [{ kind: "turn_ended" }];
  const named = typeof stopReason === "string" ? stopReason : JSON.stringify(stopReason);
  if (stopReason === "refusal") return [{ kind: "turn_ended", stop: { reason: "refusal", stopReason, detail: "agy refused the turn (stopReason refusal)" } }];
  return [{ kind: "turn_ended", stop: { reason: "unknown_stop_reason", stopReason: named, detail: `agy ended the turn with an unrecognised stopReason ${named}`.slice(0, 500) } }];
}

const AGY_STEER_REFUSED = /^Can't add this prompt to session .*: the running prompt is /;
export const AGY_OPEN_PROMPT_LIMIT = 64;

export function agySteerRefused(row: Record<string, unknown>): boolean {
  const message = asObject(row.error)?.message;
  return typeof message === "string" && AGY_STEER_REFUSED.test(message);
}

function agyPromptServed(row: Record<string, unknown>): boolean {
  if ("error" in row || !("result" in row)) return false;
  const stopReason = asObject(row.result)?.stopReason;
  return stopReason === "end_turn" || stopReason === undefined;
}

export function agyPermissionAnswer(params: unknown, allow: boolean): Record<string, unknown> {
  const options = asObject(params)?.options;
  const rows = Array.isArray(options) ? options.map(asObject) : [];
  const kinds = allow ? ["allow_once", "allow_always"] : ["reject_once", "reject_always"];
  for (const kind of kinds) {
    const option = rows.find((row) => row?.kind === kind && typeof row.optionId === "string");
    if (option) return { outcome: { outcome: "selected", optionId: option.optionId } };
  }
  return { outcome: { outcome: "cancelled" } };
}

export function agyAcpAdapter(opts: AgyAcpOptions): HarnessAdapter {
  const steps: Array<[AgyAcpConfigStep, string]> = [
    ...(opts.model ? [["model", opts.model] as [AgyAcpConfigStep, string]] : []),
    ...(opts.effort ? [["thought_level", opts.effort] as [AgyAcpConfigStep, string]] : []),
    ...(opts.mode ? [["mode", opts.mode] as [AgyAcpConfigStep, string]] : []),
  ];
  let turnReply = "";
  let turnReplyOverflowed = false;
  const openPrompts = new Map<number, string>();
  const refusedSteers = new Map<number, string>();
  let cancelRequested = false;
  let resent: { reply: string; signals: AdapterSignal[] } | undefined;
  const setupMethod = opts.resumeSessionId ? "session/resume" : "session/new";
  let systemPromptAccepted = false;
  const setupLine = (): string => acpRequest(AGY_ACP_SETUP_ID, setupMethod, {
    cwd: opts.cwd,
    mcpServers: [],
    ...(opts.resumeSessionId ? { sessionId: opts.resumeSessionId } : {}),
    ...(systemPromptAccepted && opts.systemPromptAppend ? { _meta: { antigravity: { systemPrompt: { append: opts.systemPromptAppend } } } } : {}),
  });

  let harnessVersion: string | undefined;

  function configureFrom(index: number, sessionId: string): AdapterSignal[] {
    const step = steps[index];
    if (!step) return bootedToIdle(sessionId).map((signal) => (signal.kind === "booted" && harnessVersion !== undefined ? { ...signal, harnessVersion } : signal));
    const [configId, value] = step;
    return [{ kind: "respond", lines: [acpRequest(`${AGY_ACP_CONFIG_PREFIX}${index}:${sessionId}`, "session/set_config_option", { sessionId, configId, value })] }];
  }

  function promptReplySignals(row: Record<string, unknown>, id: number, line: string): AdapterSignal[] {
    if (resent?.reply === line) return resent.signals;
    const written = openPrompts.get(id);
    if (agySteerRefused(row)) {
      openPrompts.delete(id);
      if (written !== undefined) refusedSteers.set(id, written);
      return [];
    }
    const served = agyPromptServed(row);
    if (served && written !== undefined) {
      for (const earlier of [...openPrompts.keys()]) {
        if (earlier === id) break;
        openPrompts.delete(earlier);
      }
    }
    openPrompts.delete(id);
    const reply = turnReply;
    const replyOverflowed = turnReplyOverflowed;
    turnReply = "";
    turnReplyOverflowed = false;
    if (served && openPrompts.size > 0) return [];
    cancelRequested = false;
    const replyError = served && !replyOverflowed ? agyReplyErrorSignals(reply) : null;
    const ended = replyError ?? agyPromptEndSignals(row);
    if (refusedSteers.size === 0) return ended;
    for (const [steerId, steerLine] of refusedSteers) openPrompts.set(steerId, steerLine);
    const signals: AdapterSignal[] = [...ended, { kind: "respond", lines: [...refusedSteers.values()] }];
    refusedSteers.clear();
    resent = { reply: line, signals };
    return signals;
  }

  function responseSignals(row: Record<string, unknown>, line: string): AdapterSignal[] {
    const error = "error" in row ? String(asObject(row.error)?.message ?? "agy ACP request failed") : undefined;
    if (typeof row.id === "number" && row.id >= AGY_ACP_PROMPT_ID_BASE) return promptReplySignals(row, row.id, line);
    if (row.id === AGY_ACP_INITIALIZE_ID) {
      if (error !== undefined) return acpFailure(error, true);
      systemPromptAccepted = agyAdvertisesSystemPromptAppend(row.result);
      const reported = asObject(asObject(row.result)?.agentInfo)?.version;
      if (typeof reported === "string" && reported.length > 0) harnessVersion = reported;
      if (opts.resumeSessionId) {
        const result = asObject(row.result);
        const caps = asObject(result?.agentCapabilities);
        const sessions = asObject(caps?.sessionCapabilities ?? result?.sessionCapabilities);
        if (!sessions || !("resume" in sessions)) return acpFailure("Installed agy ACP does not advertise session/resume", true);
      }
      if (opts.authMethodId) return [{ kind: "respond", lines: [acpRequest(AGY_ACP_AUTHENTICATE_ID, "authenticate", { methodId: opts.authMethodId })] }];
      return [{ kind: "respond", lines: [setupLine()] }];
    }
    if (row.id === AGY_ACP_AUTHENTICATE_ID) {
      if (error !== undefined) return [{ kind: "flag", flag: "auth_needed", action: "set", detail: error.slice(0, 500) }];
      return [{ kind: "respond", lines: [setupLine()] }];
    }
    if (row.id === AGY_ACP_SETUP_ID) {
      if (error !== undefined) return acpFailure(error, true);
      const result = asObject(row.result);
      const sessionId = nonEmptyString(result?.sessionId) ?? opts.resumeSessionId;
      if (!sessionId) return acpFailure(`agy ${setupMethod} returned no sessionId`, true);
      return configureFrom(0, sessionId);
    }
    if (typeof row.id === "string" && row.id.startsWith(AGY_ACP_CONFIG_PREFIX)) {
      const rest = row.id.slice(AGY_ACP_CONFIG_PREFIX.length);
      const colon = rest.indexOf(":");
      const index = Number(rest.slice(0, colon));
      const sessionId = rest.slice(colon + 1);
      if (colon <= 0 || !Number.isSafeInteger(index) || !sessionId) return [];
      if (error !== undefined) {
        const step = steps[index];
        return acpFailure(step ? `agy rejected ${step[0]} ${step[1]}: ${error}` : error, true);
      }
      return configureFrom(index + 1, sessionId);
    }
    return [];
  }

  function methodSignals(row: Record<string, unknown>): AdapterSignal[] {
    if (row.id !== undefined && row.id !== null) {
      if (row.method === "session/request_permission") {
        return [{ kind: "respond", lines: [JSON.stringify({ jsonrpc: "2.0", id: row.id, result: agyPermissionAnswer(row.params, opts.allowPermissions) })] }];
      }
      return [{ kind: "respond", lines: [JSON.stringify({ jsonrpc: "2.0", id: row.id, error: { code: AGY_ACP_METHOD_NOT_FOUND, message: `unsupported client method: ${String(row.method)}` } })] }];
    }
    if (row.method !== "session/update") return [];
    const params = asObject(row.params);
    if (asObject(params?._meta)?.isReplay === true) return [];
    const update = asObject(params?.update);
    const kind = update?.sessionUpdate;
    if (kind === "agent_message_chunk") {
      const content = asObject(update?.content);
      if (content?.type === "text" && typeof content.text === "string" && !turnReplyOverflowed) {
        turnReply += content.text;
        if (turnReply.length > AGY_REPLY_ERROR_MAX_CHARS) {
          turnReply = "";
          turnReplyOverflowed = true;
        }
      }
    }
    return kind === "agent_message_chunk" || kind === "agent_thought_chunk" || kind === "tool_call" || kind === "tool_call_update"
      ? [{ kind: "turn_started" }]
      : [];
  }

  return {
    harness: "agy",
    acceptsMidTurn: true,
    readyAtSpawn: false,
    bootLines: () => [acpRequest(AGY_ACP_INITIALIZE_ID, "initialize", {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: "Honeybee", version: "2" },
    })],
    parseLine(line: string): AdapterSignal[] {
      const row = parseJsonLine(line);
      if (!row) return [];
      return typeof row.method === "string" ? methodSignals(row) : responseSignals(row, line);
    },
    encodeMessage(body: string, ctx: EncodeContext): string | null {
      if (!ctx.sessionId) return null;
      if (ctx.turnActive && (ctx.freshTurn || cancelRequested)) return null;
      const id = AGY_ACP_PROMPT_ID_BASE + ctx.messageId;
      const line = acpRequest(id, "session/prompt", { sessionId: ctx.sessionId, prompt: [{ type: "text", text: body }] });
      if (ctx.probe) return line;
      if (!ctx.turnActive) {
        turnReply = "";
        turnReplyOverflowed = false;
        cancelRequested = false;
      }
      openPrompts.delete(id);
      openPrompts.set(id, line);
      if (openPrompts.size > AGY_OPEN_PROMPT_LIMIT) {
        const oldest = openPrompts.keys().next();
        if (!oldest.done) openPrompts.delete(oldest.value);
      }
      return line;
    },
    encodeInterrupt(ctx: InterruptContext): string | null {
      if (!ctx.sessionId) return null;
      cancelRequested = true;
      return JSON.stringify({ jsonrpc: "2.0", method: "session/cancel", params: { sessionId: ctx.sessionId } });
    },
  };
}

/**
 * agy stream-json projection, captured from agy 1.1.24 on 2026-09-02.
 * HSR logs both the user envelopes written to stdin and agy's stdout lines.
 */
type JsonObject = Record<string, unknown>;
interface AssistantFragment {
  text: string;
  providerEventId?: string;
}

const TERMINAL_TOOL_STATES = new Set(["DONE", "ERROR", "FAILED", "CANCELED"]);
const ERROR_TOOL_STATES = new Set(["ERROR", "FAILED", "CANCELED"]);
const USAGE_KEYS = ["input", "output", "cacheRead", "cacheWrite", "reasoning", "total"] as const;

/** Each emitted-identity set retains its most recent distinct emissions in FIFO order. */
export const AGY_DEDUPE_LIMIT = 1024;

function rememberEmission(identities: Set<string>, id: string): void {
  identities.add(id);
  if (identities.size > AGY_DEDUPE_LIMIT) {
    const oldest = identities.values().next();
    if (!oldest.done) identities.delete(oldest.value);
  }
}

function isEmittedIdentities(value: unknown): boolean {
  return Array.isArray(value) && value.length <= AGY_DEDUPE_LIMIT && checkpointStrings(value);
}

function textFromContent(value: unknown): string | undefined {
  if (typeof value === "string") return nonEmptyString(value);
  if (!Array.isArray(value)) return undefined;
  const text = value.flatMap((entry) => {
    const block = asObject(entry);
    return block?.type === "text" && typeof block.text === "string" && block.text.trim().length > 0
      ? [block.text]
      : [];
  });
  return text.length > 0 ? text.join("\n") : undefined;
}

function usageFrom(value: unknown): TranscriptTokenUsage | undefined {
  const usage = asObject(value);
  if (!usage) return undefined;
  const input = finiteNumber(usage.input_tokens);
  const output = finiteNumber(usage.output_tokens);
  const cacheRead = finiteNumber(usage.cache_read_tokens);
  const cacheWrite = finiteNumber(usage.cache_write_tokens);
  const reasoning = finiteNumber(usage.thinking_tokens);
  const total = finiteNumber(usage.total_tokens);
  const projected: TranscriptTokenUsage = {
    ...(input !== undefined ? { input } : {}),
    ...(output !== undefined ? { output } : {}),
    ...(cacheRead !== undefined ? { cacheRead } : {}),
    ...(cacheWrite !== undefined ? { cacheWrite } : {}),
    ...(reasoning !== undefined ? { reasoning } : {}),
    ...(total !== undefined ? { total } : {}),
  };
  return Object.keys(projected).length > 0 ? projected : undefined;
}

function usageDelta(
  current: TranscriptTokenUsage,
  previous: TranscriptTokenUsage | undefined,
  subtractPrevious: boolean,
): TranscriptTokenUsage {
  const projected: TranscriptTokenUsage = {};
  for (const key of USAGE_KEYS) {
    const value = current[key];
    if (value === undefined) continue;
    const before = previous?.[key];
    projected[key] = subtractPrevious && before !== undefined && value >= before
      ? value - before
      : value;
  }
  return projected;
}

function printableOutput(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (value === undefined) return undefined;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

// checkpoint-digest:start
interface AgyCheckpointState {
  threadId: string | null;
  sawAssistantText: boolean;
  previousResultUsage: TranscriptTokenUsage | null;
  previousNumTurns: number | null;
  previousDurationSeconds: number | null;
  assistantFragments: Array<[string, AssistantFragment]>;
  emittedAssistantMessages: string[];
  emittedToolCalls: string[];
  emittedToolResults: string[];
  acp?: AgyAcpCheckpointState;
}

interface AgyAcpPermission {
  title: string;
  options: Array<[string, string]>;
}

interface AgyAcpCheckpointState {
  stream: GrokCheckpointState;
  model: string | null;
  effort: string | null;
  contextWindow: number | null;
  permissions: Array<[string, AgyAcpPermission]>;
  turnPrompts?: number[];
  refusedPrompts?: number[];
  question?: AgyAcpQuestion;
}

interface AgyAcpQuestion {
  callId: string;
  text: string;
  held: string;
}

export const AGY_QUESTION_TOOL = "ask_question";
const AGY_RECOMMENDED_MARK = /^\(recommended\)\s*|\s*\(recommended\)$/i;

export interface AgyQuestionOption {
  label: string;
  recommended?: true;
}

export interface AgyQuestionInput {
  questions: Array<{ question: string; multiSelect: boolean; options: AgyQuestionOption[] }>;
}

export function agyQuestionFallbackText(value: unknown): string | undefined {
  const raw = asObject(value)?.questions;
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const blocks: string[] = [];
  for (const entry of raw) {
    const asked = asObject(entry);
    const options = asked?.options ?? [];
    if (typeof asked?.question !== "string" || asked.question.trim().length === 0) return undefined;
    if (!Array.isArray(options) || !options.every((option) => typeof option === "string" && option.trim().length > 0)) return undefined;
    blocks.push(`${asked.question}\n${options.map((option, index) => `- [${index + 1}] ${option}\n`).join("")}`);
  }
  return `\n${blocks.join("\n")}`;
}

export function agyQuestionInput(value: unknown): AgyQuestionInput | undefined {
  if (agyQuestionFallbackText(value) === undefined) return undefined;
  const raw = asObject(value)!.questions as Array<{ question: string; is_multi_select?: unknown; options?: string[] }>;
  return {
    questions: raw.map((asked) => ({
      question: asked.question,
      multiSelect: asked.is_multi_select === true,
      options: (asked.options ?? []).map((option): AgyQuestionOption => {
        const label = option.replace(AGY_RECOMMENDED_MARK, "").trim();
        return label.length > 0 && label !== option.trim() ? { label, recommended: true } : { label: option };
      }),
    })),
  };
}

function isAgyAcpQuestion(value: unknown): boolean {
  return checkpointRecord(value, { callId: checkpointString, text: checkpointString, held: checkpointString });
}

export const AGY_ACP_PERMISSION_LIMIT = 64;
export const AGY_ACP_PROMPT_LIMIT = 64;
export const AGY_STEER_HELD_TEXT = "agy did not take this message during its turn; it is sent again when the turn ends";

function isAgyAcpPromptIds(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0 && value.length <= AGY_ACP_PROMPT_LIMIT
    && value.every((id) => Number.isSafeInteger(id)) && new Set(value).size === value.length;
}

function isAgyAcpPermission(value: unknown): boolean {
  const v = asObject(value);
  return !!v && checkpointRecord(v, {
    title: checkpointString,
    options: (options) => Array.isArray(options) && options.every((entry) => Array.isArray(entry) && entry.length === 2 && checkpointString(entry[0]) && checkpointString(entry[1])),
  });
}

function isAgyAcpCheckpointState(value: unknown): boolean {
  const v = asObject(value);
  return !!v && checkpointRecord(v, {
    stream: isGrokCheckpointState,
    model: checkpointNullable(checkpointString),
    effort: checkpointNullable(checkpointString),
    contextWindow: checkpointNullable(checkpointNumber),
    permissions: (entries) => Array.isArray(entries) && entries.length <= AGY_ACP_PERMISSION_LIMIT && checkpointEntries(isAgyAcpPermission)(entries),
    ...(Object.hasOwn(v, "turnPrompts") ? { turnPrompts: isAgyAcpPromptIds } : {}),
    ...(Object.hasOwn(v, "refusedPrompts") ? { refusedPrompts: isAgyAcpPromptIds } : {}),
    ...(Object.hasOwn(v, "question") ? { question: isAgyAcpQuestion } : {}),
  });
}

function acpUsageFrom(value: unknown): TranscriptTokenUsage | undefined {
  const usage = asObject(value);
  if (!usage) return undefined;
  const input = finiteNumber(usage.inputTokens);
  const output = finiteNumber(usage.outputTokens);
  const cacheRead = finiteNumber(usage.cachedReadTokens);
  const cacheWrite = finiteNumber(usage.cachedWriteTokens);
  const reasoning = finiteNumber(usage.thoughtTokens);
  const total = finiteNumber(usage.totalTokens);
  const projected: TranscriptTokenUsage = {
    ...(input !== undefined ? { input } : {}),
    ...(output !== undefined ? { output } : {}),
    ...(cacheRead !== undefined ? { cacheRead } : {}),
    ...(cacheWrite !== undefined ? { cacheWrite } : {}),
    ...(reasoning !== undefined ? { reasoning } : {}),
    ...(total !== undefined ? { total } : {}),
  };
  return Object.keys(projected).length > 0 ? projected : undefined;
}

function isAcpRow(row: JsonObject): boolean {
  return row.jsonrpc !== undefined || typeof row.method === "string";
}

interface AgyAcpProjection {
  push(row: JsonObject, line: string): TranscriptProjectedEvent[];
  flush(): TranscriptProjectedEvent[];
  state(): AgyAcpCheckpointState;
}

function createAgyAcpProjection(restored?: AgyAcpCheckpointState): AgyAcpProjection {
  const stream = createGrokProjector(restored?.stream);
  let model = restored?.model ?? null;
  let effort = restored?.effort ?? null;
  let contextWindow = restored?.contextWindow ?? null;
  const permissions = new Map<string, AgyAcpPermission>(restored?.permissions);
  const turnPrompts: number[] = [...(restored?.turnPrompts ?? [])];
  const refusedPrompts: number[] = [...(restored?.refusedPrompts ?? [])];
  let question: AgyAcpQuestion | undefined = restored?.question ? { ...restored.question } : undefined;

  function chunkLine(text: string): string {
    return JSON.stringify({ method: "session/update", params: { update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } } });
  }

  function releaseQuestion(): TranscriptProjectedEvent[] {
    const held = question?.held;
    question = undefined;
    return held ? stream.pushLine(chunkLine(held)) : [];
  }

  function questionAsked(row: JsonObject, update: JsonObject, line: string): TranscriptProjectedEvent[] {
    const released = question && update.toolCallId === question.callId ? [] : releaseQuestion();
    const raw = update.rawInput ?? update.args;
    const input = agyQuestionInput(raw);
    if (!input) return [...released, ...stream.pushLine(line)];
    const events = stream.pushLine(JSON.stringify({ ...row, params: { ...asObject(row.params), update: { ...update, title: AGY_QUESTION_TOOL, rawInput: input } } }));
    const call = events.find((event) => event.kind === "tool_call");
    if (call?.kind === "tool_call") question = { callId: call.callId, text: agyQuestionFallbackText(raw)!, held: "" };
    return [...released, ...events];
  }

  function questionChunk(pending: AgyAcpQuestion, update: JsonObject, line: string): TranscriptProjectedEvent[] {
    const content = asObject(update.content);
    if (content?.type !== "text" || typeof content.text !== "string") return [...releaseQuestion(), ...stream.pushLine(line)];
    const seen = pending.held + content.text;
    if (seen.length < pending.text.length && pending.text.startsWith(seen)) {
      pending.held = seen;
      return [];
    }
    question = undefined;
    if (!seen.startsWith(pending.text)) return stream.pushLine(chunkLine(seen));
    const rest = seen.slice(pending.text.length);
    return [
      ...stream.flush(),
      { kind: "message", ts: null, role: "assistant", text: pending.text, fallbackForCallId: pending.callId },
      ...(rest.length > 0 ? stream.pushLine(chunkLine(rest)) : []),
    ];
  }

  function forgetPrompt(ids: number[], id: number): boolean {
    const at = ids.indexOf(id);
    if (at >= 0) ids.splice(at, 1);
    return at >= 0;
  }

  function rememberPrompt(ids: number[], id: number): void {
    forgetPrompt(ids, id);
    ids.push(id);
    if (ids.length > AGY_ACP_PROMPT_LIMIT) ids.shift();
  }

  function trackOptions(value: unknown): void {
    if (!Array.isArray(value)) return;
    const options = value.map(asObject);
    const selected = options.find((option) => option?.id === "model")?.currentValue;
    if (typeof selected !== "string" || selected.length === 0) return;
    const level = options.find((option) => option?.id === "thought_level")?.currentValue;
    model = selected;
    effort = typeof level === "string" && level.length > 0 ? level : null;
  }

  function trackResult(result: JsonObject | undefined): void {
    if (!result) return;
    if (Array.isArray(result.configOptions)) {
      trackOptions(result.configOptions);
      return;
    }
    const current = nonEmptyString(asObject(result.models)?.currentModelId);
    if (current) {
      model = current;
      effort = null;
    }
  }

  function modelId(): string | undefined {
    if (!model) return undefined;
    return effort ? `${model}-${effort}` : model;
  }

  function rememberPermission(key: string, permission: AgyAcpPermission): void {
    permissions.delete(key);
    permissions.set(key, permission);
    if (permissions.size > AGY_ACP_PERMISSION_LIMIT) {
      const oldest = permissions.keys().next();
      if (!oldest.done) permissions.delete(oldest.value);
    }
  }

  function permissionRequested(row: JsonObject): TranscriptProjectedEvent[] {
    const params = asObject(row.params);
    const tool = asObject(params?.toolCall);
    const title = nonEmptyString(tool?.title) ?? nonEmptyString(tool?.name) ?? "tool";
    const options = (Array.isArray(params?.options) ? params.options : []).flatMap((raw): Array<[string, string]> => {
      const option = asObject(raw);
      const optionId = nonEmptyString(option?.optionId);
      return optionId ? [[optionId, nonEmptyString(option?.kind) ?? nonEmptyString(option?.name) ?? optionId]] : [];
    });
    rememberPermission(JSON.stringify(row.id), { title, options });
    const choices = options.map(([optionId, kind]) => `${optionId} (${kind})`).join(", ");
    return [...stream.flush(), { kind: "message", ts: null, role: "system", text: `Permission requested: ${title}${choices ? ` [${choices}]` : ""}` }];
  }

  function permissionAnswered(row: JsonObject, permission: AgyAcpPermission): TranscriptProjectedEvent[] {
    const outcome = asObject(asObject(row.result)?.outcome);
    const optionId = nonEmptyString(outcome?.optionId);
    const kind = optionId ? permission.options.find(([id]) => id === optionId)?.[1] : undefined;
    const verdict = outcome?.outcome !== "selected" || !optionId ? "cancelled"
      : kind?.startsWith("allow") ? "allowed"
        : kind?.startsWith("reject") ? "denied" : `answered ${optionId}`;
    return [{ kind: "message", ts: null, role: "system", text: `Permission ${verdict}: ${permission.title}` }];
  }

  function promptUsage(result: JsonObject | undefined, steeredPrompt?: number): TranscriptProjectedEvent[] {
    const usage = acpUsageFrom(result?.usage);
    const reported = modelId();
    return usage ? [{
      kind: "token_usage",
      ts: null,
      usage,
      scope: "turn",
      ...(steeredPrompt !== undefined ? { providerTurnId: `agy-prompt-${steeredPrompt}` } : {}),
      ...(reported ? { model: reported } : {}),
      ...(contextWindow !== null ? { modelContextWindow: contextWindow } : {}),
    }] : [];
  }

  function promptWritten(id: number, line: string): TranscriptProjectedEvent[] {
    const resent = forgetPrompt(refusedPrompts, id);
    const steer = turnPrompts.length > 0;
    rememberPrompt(turnPrompts, id);
    if (resent) return steer ? [] : [...stream.flush(), { kind: "turn_start", ts: null }];
    const events = stream.pushLine(line);
    return steer ? events.filter((event) => event.kind !== "turn_start") : events;
  }

  function promptAnswered(row: JsonObject, id: number): TranscriptProjectedEvent[] {
    if (agySteerRefused(row)) {
      forgetPrompt(turnPrompts, id);
      rememberPrompt(refusedPrompts, id);
      return [...stream.flush(), { kind: "message", ts: null, role: "system", text: AGY_STEER_HELD_TEXT }];
    }
    if (!agyPromptServed(row)) {
      forgetPrompt(turnPrompts, id);
      return promptEnded(row);
    }
    const steered = turnPrompts.length > 1 || turnPrompts.length === 1 && turnPrompts[0] !== id;
    if (turnPrompts.length > 0 && turnPrompts.at(-1) !== id) return promptUsage(asObject(row.result), id);
    turnPrompts.length = 0;
    return promptEnded(row, steered ? id : undefined);
  }

  function promptEnded(row: JsonObject, steeredPrompt?: number): TranscriptProjectedEvent[] {
    const events = stream.pushLine(JSON.stringify({ method: "session/prompt_complete" }));
    const closing = events.pop();
    const result = asObject(row.result);
    const error = asObject(row.error);
    if (error) events.push({ kind: "message", ts: null, role: "system", text: `agy error: ${String(error.message ?? "request failed")}` });
    events.push(...promptUsage(result, steeredPrompt));
    const stopReason = nonEmptyString(result?.stopReason) ?? (error ? "error" : undefined);
    if (stopReason === "cancelled") events.push({ kind: "interrupt", ts: closing?.ts ?? null, reason: "cancelled" });
    events.push({
      kind: "turn_end",
      ts: closing?.ts ?? null,
      ...(stopReason ? { finishReason: stopReason } : {}),
      ...(stopReason === "cancelled" || error ? { interrupted: true } : {}),
    });
    return events;
  }

  function pushRow(row: JsonObject, line: string): TranscriptProjectedEvent[] {
    const method = typeof row.method === "string" ? row.method : undefined;
    if (method === "session/update") {
      const update = asObject(asObject(row.params)?.update);
      const kind = update?.sessionUpdate;
      if (update && question && kind === "agent_message_chunk") return questionChunk(question, update, line);
      if (update && (kind === "tool_call" || kind === "tool_call_update") && update.name === AGY_QUESTION_TOOL) return questionAsked(row, update, line);
      if (update?.sessionUpdate === "config_option_update") {
        trackOptions(update.configOptions);
        return [];
      }
      if (update?.sessionUpdate === "usage_update") {
        const size = finiteNumber(update.size);
        if (size !== undefined && size > 0) contextWindow = size;
        return [];
      }
      return [...releaseQuestion(), ...stream.pushLine(line)];
    }
    return [...releaseQuestion(), ...pushOther(row, line, method)];
  }

  function pushOther(row: JsonObject, line: string, method: string | undefined): TranscriptProjectedEvent[] {
    if (method === "session/request_permission" && row.id !== undefined && row.id !== null) return permissionRequested(row);
    if (method === "session/prompt" && typeof row.id === "number" && row.id >= AGY_ACP_PROMPT_ID_BASE) return promptWritten(row.id, line);
    if (method === "initialize") {
      turnPrompts.length = 0;
      refusedPrompts.length = 0;
    }
    if (method !== undefined) return stream.pushLine(line);
    if (row.id === undefined || row.id === null) return [];
    const key = JSON.stringify(row.id);
    const permission = permissions.get(key);
    if (permission && ("result" in row || "error" in row) && asObject(row.result)?.outcome !== undefined) {
      permissions.delete(key);
      return permissionAnswered(row, permission);
    }
    if (typeof row.id === "number" && row.id >= AGY_ACP_PROMPT_ID_BASE && ("result" in row || "error" in row)) return promptAnswered(row, row.id);
    trackResult(asObject(row.result));
    return [];
  }

  return {
    push: pushRow,
    flush: () => [...(question?.held ? releaseQuestion() : []), ...stream.flush()],
    state: () => ({
      stream: stream.checkpoint().state as GrokCheckpointState,
      model,
      effort,
      contextWindow,
      permissions: [...permissions].map(([key, value]) => [key, { title: value.title, options: value.options.map(([id, kind]) => [id, kind] as [string, string]) }]),
      ...(turnPrompts.length > 0 ? { turnPrompts: [...turnPrompts] } : {}),
      ...(refusedPrompts.length > 0 ? { refusedPrompts: [...refusedPrompts] } : {}),
      ...(question ? { question: { ...question } } : {}),
    }),
  };
}
function isUsage(value: unknown): boolean {
  const v = asObject(value);
  return !!v && Object.keys(v).every((key) => USAGE_KEYS.some((allowed) => allowed === key) && checkpointNumber(v[key]));
}
function isFragment(value: unknown): boolean {
  const v = asObject(value);
  return !!v && checkpointRecord(v, { text: checkpointString,
    ...(Object.hasOwn(v, "providerEventId") ? { providerEventId: checkpointString } : {}),
  });
}

export function isAgyCheckpointState(value: unknown): value is AgyCheckpointState {
  const hasAcp = asObject(value) !== undefined && Object.hasOwn(value as object, "acp");
  return checkpointRecord(value, {
    threadId: checkpointNullable(checkpointString),
    sawAssistantText: checkpointBoolean,
    previousResultUsage: checkpointNullable(isUsage),
    previousNumTurns: checkpointNullable(checkpointNumber),
    previousDurationSeconds: checkpointNullable(checkpointNumber),
    assistantFragments: checkpointEntries(isFragment),
    emittedAssistantMessages: isEmittedIdentities,
    emittedToolCalls: isEmittedIdentities,
    emittedToolResults: isEmittedIdentities,
    ...(hasAcp ? { acp: isAgyAcpCheckpointState } : {}),
  });
}
export function createAgyProjector(restored?: AgyCheckpointState): TranscriptProjector {
  let acp: AgyAcpProjection | undefined = restored?.acp ? createAgyAcpProjection(restored.acp) : undefined;
  let threadId: string | undefined = restored?.threadId ?? undefined;
  let sawAssistantText = restored?.sawAssistantText ?? false;
  let previousResultUsage: TranscriptTokenUsage | undefined = restored?.previousResultUsage ?? undefined;
  let previousNumTurns: number | undefined = restored?.previousNumTurns ?? undefined;
  let previousDurationSeconds: number | undefined = restored?.previousDurationSeconds ?? undefined;
  const assistantFragments = new Map<string, AssistantFragment>(restored?.assistantFragments);
  const emittedAssistantMessages = new Set<string>(restored?.emittedAssistantMessages);
  const emittedToolCalls = new Set<string>(restored?.emittedToolCalls);
  const emittedToolResults = new Set<string>(restored?.emittedToolResults);

  function rememberThread(value: unknown): void {
    const next = nonEmptyString(value);
    if (!next) return;
    if (threadId !== undefined && threadId !== next) {
      previousResultUsage = undefined;
      previousNumTurns = undefined;
      previousDurationSeconds = undefined;
      assistantFragments.clear();
      emittedAssistantMessages.clear();
      emittedToolCalls.clear();
      emittedToolResults.clear();
    }
    threadId = next;
  }

  function thread(): { threadId?: string } {
    return threadId ? { threadId } : {};
  }

  function toolCallId(update: JsonObject): string {
    const stepIndex = finiteNumber(update.step_index);
    return `agy:${threadId ?? "unknown"}:${stepIndex ?? "unknown"}`;
  }

  function assistantMessage(fragment: AssistantFragment): TranscriptProjectedEvent {
    return {
      kind: "message",
      ts: null,
      ...thread(),
      role: "assistant",
      text: fragment.text,
      ...(fragment.providerEventId ? { providerEventId: fragment.providerEventId } : {}),
    };
  }

  function projectStep(update: JsonObject): TranscriptProjectedEvent[] {
    rememberThread(update.conversation_id);
    const stepType = nonEmptyString(update.step_type);
    if (stepType === "user_input") return [];

    if (stepType === "agent_response") {
      const stepIndex = finiteNumber(update.step_index);
      const eventId = `agy:${threadId ?? "unknown"}:${stepIndex ?? "unknown"}`;
      const delta = typeof update.text_delta === "string" ? update.text_delta : "";
      if (!emittedAssistantMessages.has(eventId) && delta.length > 0) {
        const held = assistantFragments.get(eventId);
        assistantFragments.set(eventId, {
          text: `${held?.text ?? ""}${delta}`,
          ...(stepIndex !== undefined ? { providerEventId: eventId } : {}),
        });
      }
      const state = nonEmptyString(update.state)?.toUpperCase();
      if (state !== "DONE" || emittedAssistantMessages.has(eventId)) return [];
      const fragment = assistantFragments.get(eventId);
      assistantFragments.delete(eventId);
      if (!fragment || fragment.text.trim().length === 0) return [];
      rememberEmission(emittedAssistantMessages, eventId);
      sawAssistantText = true;
      return [assistantMessage(fragment)];
    }

    if (stepType !== "tool") return [];
    const state = nonEmptyString(update.state)?.toUpperCase();
    const info = asObject(update.tool_info);
    const name = nonEmptyString(update.tool_name) ?? nonEmptyString(info?.name) ?? "tool";
    const callId = toolCallId(update);
    if (state === "ACTIVE" && !emittedToolCalls.has(callId)) {
      rememberEmission(emittedToolCalls, callId);
      return [{
        kind: "tool_call",
        ts: null,
        ...thread(),
        callId,
        name,
        ...(info?.parameters !== undefined ? { input: info.parameters } : {}),
      }];
    }
    if (state && TERMINAL_TOOL_STATES.has(state) && !emittedToolResults.has(callId)) {
      rememberEmission(emittedToolResults, callId);
      const output = printableOutput(info?.output) ?? printableOutput(info?.error);
      return [{
        kind: "tool_result",
        ts: null,
        ...thread(),
        callId,
        name,
        isError: ERROR_TOOL_STATES.has(state),
        ...(output !== undefined ? { output } : {}),
      }];
    }
    return [];
  }

  function projectResult(result: JsonObject): TranscriptProjectedEvent[] {
    rememberThread(result.conversation_id);
    const events: TranscriptProjectedEvent[] = [];
    const response = nonEmptyString(result.response);
    const numTurns = finiteNumber(result.num_turns);
    const turnId = threadId && numTurns !== undefined ? `${threadId}:${numTurns}` : undefined;
    if (response && !sawAssistantText) {
      events.push({ kind: "message", ts: null, ...thread(), role: "assistant", text: response });
    }

    const cumulativeUsage = usageFrom(result.usage);
    if (cumulativeUsage) {
      const canSubtract = previousResultUsage !== undefined
        && previousNumTurns !== undefined
        && numTurns !== undefined
        && numTurns > previousNumTurns;
      events.push({
        kind: "token_usage",
        ts: null,
        ...thread(),
        usage: usageDelta(cumulativeUsage, previousResultUsage, canSubtract),
        scope: "turn",
        ...(turnId ? { providerTurnId: turnId } : {}),
      });
    }

    const status = nonEmptyString(result.status);
    if (status === "ERROR") {
      const reason = nonEmptyString(result.error) ?? response ?? "agy result error";
      events.push({ kind: "interrupt", ts: null, ...thread(), reason });
    }
    const durationSeconds = finiteNumber(result.duration_seconds);
    let turnDurationSeconds: number | undefined;
    if (previousNumTurns === undefined && numTurns === 1) {
      turnDurationSeconds = durationSeconds;
    } else if (
      durationSeconds !== undefined
      && previousDurationSeconds !== undefined
      && previousNumTurns !== undefined
      && numTurns !== undefined
      && numTurns > previousNumTurns
      && durationSeconds >= previousDurationSeconds
    ) {
      turnDurationSeconds = durationSeconds - previousDurationSeconds;
    }
    events.push({
      kind: "turn_end",
      ts: null,
      ...thread(),
      ...(turnId ? { turnId } : {}),
      ...(turnDurationSeconds !== undefined
        ? { durationMs: Math.round(turnDurationSeconds * 1_000_000) / 1_000 }
        : {}),
      ...(status ? { finishReason: status } : {}),
      ...((status === "CANCELED" || status === "ERROR") ? { interrupted: true } : {}),
    });
    if (durationSeconds !== undefined) previousDurationSeconds = durationSeconds;
    previousResultUsage = cumulativeUsage;
    previousNumTurns = numTurns;
    assistantFragments.clear();
    sawAssistantText = false;
    return events;
  }

  return {
    harness: "agy",
    checkpoint() {
      return projectorCheckpoint("agy", {
        threadId: threadId ?? null,
        sawAssistantText: sawAssistantText,
        previousResultUsage: previousResultUsage ?? null,
        previousNumTurns: previousNumTurns ?? null,
        previousDurationSeconds: previousDurationSeconds ?? null,
        assistantFragments: [...assistantFragments],
        emittedAssistantMessages: [...emittedAssistantMessages],
        emittedToolCalls: [...emittedToolCalls],
        emittedToolResults: [...emittedToolResults],
        ...(acp ? { acp: acp.state() } : {}),
      } satisfies AgyCheckpointState);
    },

    pushLine(line: string): TranscriptProjectedEvent[] {
      const row = parseJsonLine(line);
      if (!row) return [];
      if (isAcpRow(row)) {
        acp ??= createAgyAcpProjection();
        return acp.push(row, line);
      }
      const event = nonEmptyString(row.event);
      if (!event) return [];

      if (event === "init") {
        rememberThread(row.conversation_id);
        sawAssistantText = false;
        return [];
      }
      if (event === "user") {
        const message = asObject(row.message);
        const text = textFromContent(message?.content);
        if (!text) return [];
        sawAssistantText = false;
        return [
          { kind: "turn_start", ts: null, ...thread() },
          { kind: "message", ts: null, ...thread(), role: "user", text },
        ];
      }
      if (event === "step_update") {
        const update = asObject(row.step_update);
        return update ? projectStep(update) : [];
      }
      if (event === "result") {
        const result = asObject(row.result);
        return result ? projectResult(result) : [];
      }
      return [{ kind: "unknown", ts: null, ...thread(), nativeType: event }];
    },
    flush(): TranscriptProjectedEvent[] {
      const events: TranscriptProjectedEvent[] = [];
      for (const [eventId, fragment] of assistantFragments) {
        if (fragment.text.trim().length === 0) continue;
        rememberEmission(emittedAssistantMessages, eventId);
        events.push(assistantMessage(fragment));
      }
      assistantFragments.clear();
      if (events.length > 0) sawAssistantText = true;
      return acp ? [...acp.flush(), ...events] : events;
    },
  };
}
// checkpoint-digest:end

export const agyTranscripts: TranscriptFamily = {
  harness: "agy",
  createProjector: () => createAgyProjector(),
  restoreProjector: (state) => isAgyCheckpointState(state) ? createAgyProjector(state) : undefined,
  openEvents: (state) => isAgyCheckpointState(state) ? createAgyProjector(state).flush() : [],
};
