import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { CLAUDE_HOME_DEFAULT_MODEL } from "./homeDefaults.ts";

export class ContextPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContextPolicyError";
  }
}

export const CONTEXT_WINDOWS = ["1m", "200k"] as const;
export type ContextWindow = (typeof CONTEXT_WINDOWS)[number];

export const CONTEXT_WINDOW_TOKENS: Record<ContextWindow, number> = { "1m": 1_000_000, "200k": 200_000 };
export const AUTO_COMPACT_WINDOW_MIN = 100_000;
export const AUTO_COMPACT_WINDOW_MAX = 1_000_000;
export const COLD_WAKE_MIN_IDLE_MIN_MS = 60_000;
export const COLD_WAKE_MIN_IDLE_MAX_MS = 86_400_000;
export const COLD_WAKE_MIN_CONTEXT_MIN_TOKENS = 10_000;
export const COLD_WAKE_MIN_CONTEXT_MAX_TOKENS = 1_000_000;
export const ASLEEP_MAIL_BATCH_MIN_MS = 5_000;
export const ASLEEP_MAIL_BATCH_MAX_MS = 600_000;
export const CLAUDE_AUTO_COMPACT_SUMMARY_BUFFER = 13_000;
export const CLAUDE_AUTO_COMPACT_OUTPUT_RESERVE = 20_000;
export const WORKSPACE_TAG_PREFIX = "apiary:workspace=";
export const ROLE_TAG_PREFIX = "apiary:role=";
export const CONTEXT_ROLES = ["champion"] as const;
export type ContextRole = (typeof CONTEXT_ROLES)[number];
export const CHAMPION_AUTO_COMPACT_THRESHOLD = 650_000;
export const BUILTIN_ROLE_THRESHOLD: Record<ContextRole, number> = { champion: CHAMPION_AUTO_COMPACT_THRESHOLD };

export interface ClaudeLaunchFacts {
  homeAutoCompactWindow: number | null;
  envAutoCompactWindow: number | null;
  maxOutputTokens: number | null;
}

export const NO_LAUNCH_FACTS: ClaudeLaunchFacts = { homeAutoCompactWindow: null, envAutoCompactWindow: null, maxOutputTokens: null };

const CLAUDE_EXPONENT_NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)[eE][+-]?\d+$/;
const CLAUDE_GROUPED_NUMBER = /^[+-]?\d{1,3}([_,\u00A0\u202F ])\d{3}(?:\1\d{3})*$/;

export function claudeEnvAutoCompactWindow(value: string | undefined): number | null {
  if (value === undefined) return null;
  const text = value.trim();
  if (text.length === 0) return null;
  let n: number;
  if (text.length <= 32 && CLAUDE_EXPONENT_NUMBER.test(text)) {
    n = Number(text);
    if (!Number.isInteger(n)) return null;
  } else if (text.length <= 32 && CLAUDE_GROUPED_NUMBER.test(text)) {
    n = parseInt(text.replace(/[_,\u00A0\u202F ]/gu, ""), 10);
  } else {
    n = parseInt(text, 10);
  }
  if (Number.isNaN(n) || n <= 0) return null;
  return Math.min(AUTO_COMPACT_WINDOW_MAX, Math.max(AUTO_COMPACT_WINDOW_MIN, n));
}

export function builtinRoleContextPolicy(role: ContextRole, launch: ClaudeLaunchFacts = NO_LAUNCH_FACTS): ContextPolicy {
  const reserve = Math.min(launch.maxOutputTokens ?? CLAUDE_AUTO_COMPACT_OUTPUT_RESERVE, CLAUDE_AUTO_COMPACT_OUTPUT_RESERVE);
  return { autoCompactWindow: BUILTIN_ROLE_THRESHOLD[role] + CLAUDE_AUTO_COMPACT_SUMMARY_BUFFER + reserve };
}

export type ContextPolicyScope = { workspace: string } | { role: ContextRole } | null;

export function isContextRole(value: unknown): value is ContextRole {
  return CONTEXT_ROLES.includes(value as ContextRole);
}
const RESERVED_WORKSPACE_IDS = new Set(["__proto__", "constructor", "prototype"]);

export function validWorkspaceId(id: string): boolean {
  return id.length > 0 && !RESERVED_WORKSPACE_IDS.has(id);
}

function workspacePolicy(config: ContextPolicyConfig, workspace: string): ContextPolicy | undefined {
  return config.workspaces && Object.hasOwn(config.workspaces, workspace) ? config.workspaces[workspace] : undefined;
}

export const CLAUDE_CONTEXT_ENV = {
  disable1m: "CLAUDE_CODE_DISABLE_1M_CONTEXT",
  autoCompactWindow: "CLAUDE_CODE_AUTO_COMPACT_WINDOW",
  autoCompactPercent: "CLAUDE_AUTOCOMPACT_PCT_OVERRIDE",
} as const;

export interface ColdWakeHandoffPolicy {
  minIdleMs: number;
  minContextTokens: number;
}

export interface ContextPolicy {
  window?: ContextWindow;
  autoCompactWindow?: number;
  autoCompactPercent?: number;
  coldWakeHandoff?: ColdWakeHandoffPolicy;
  asleepMailBatchMs?: number;
}

export interface ContextPolicyConfig {
  default?: ContextPolicy;
  roles?: Partial<Record<ContextRole, ContextPolicy>>;
  workspaces?: Record<string, ContextPolicy>;
}

export interface ContextPolicyFacts {
  window: ContextWindow | null;
  windowTokens: number | null;
  autoCompactWindow: number | null;
  autoCompactPercent: number | null;
  thresholdTokens: number | null;
}

export const CONTEXT_POLICY_BASE_KEYS = ["window", "autoCompactWindow", "autoCompactPercent"] as const;
export const CONTEXT_POLICY_LABS_KEYS = ["coldWakeHandoff", "asleepMailBatchMs"] as const;
export const CONTEXT_POLICY_LABS_CONFIG_KEY = "contextPolicyLabs";
const CONTEXT_POLICY_KEYS: readonly string[] = [...CONTEXT_POLICY_BASE_KEYS, ...CONTEXT_POLICY_LABS_KEYS];

export type UnknownContextPolicyKey = (path: string) => void;

export function contextPolicyOf(raw: unknown, where: string, onUnknownKey?: UnknownContextPolicyKey): ContextPolicy {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw new ContextPolicyError(`${where} must be an object`);
  const value = raw as Record<string, unknown>;
  for (const key of Object.keys(value)) {
    if (CONTEXT_POLICY_KEYS.includes(key)) continue;
    if (onUnknownKey) onUnknownKey(`${where}.${key}`);
    else throw new ContextPolicyError(`${where}.${key} is not a context policy field (${CONTEXT_POLICY_KEYS.join(", ")})`);
  }
  const policy: ContextPolicy = {};
  if (value.window !== undefined) {
    if (!CONTEXT_WINDOWS.includes(value.window as ContextWindow)) throw new ContextPolicyError(`${where}.window must be one of ${CONTEXT_WINDOWS.join("|")}`);
    policy.window = value.window as ContextWindow;
  }
  if (value.autoCompactWindow !== undefined) {
    const n = value.autoCompactWindow;
    if (typeof n !== "number" || !Number.isInteger(n) || n < AUTO_COMPACT_WINDOW_MIN || n > AUTO_COMPACT_WINDOW_MAX) {
      throw new ContextPolicyError(`${where}.autoCompactWindow must be an integer from ${AUTO_COMPACT_WINDOW_MIN} to ${AUTO_COMPACT_WINDOW_MAX}`);
    }
    policy.autoCompactWindow = n;
  }
  if (value.autoCompactPercent !== undefined) {
    const n = value.autoCompactPercent;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 100) {
      throw new ContextPolicyError(`${where}.autoCompactPercent must be an integer from 1 to 100`);
    }
    policy.autoCompactPercent = n;
  }
  if (value.coldWakeHandoff !== undefined) {
    const cw = value.coldWakeHandoff;
    if (cw === null || typeof cw !== "object" || Array.isArray(cw)) {
      throw new ContextPolicyError(`${where}.coldWakeHandoff must be an object`);
    }
    const obj = cw as Record<string, unknown>;
    for (const k of Object.keys(obj)) {
      if (k !== "minIdleMs" && k !== "minContextTokens") {
        throw new ContextPolicyError(`${where}.coldWakeHandoff.${k} is not a coldWakeHandoff field (minIdleMs, minContextTokens)`);
      }
    }
    const minIdleMs = obj.minIdleMs;
    const minContextTokens = obj.minContextTokens;
    if (typeof minIdleMs !== "number" || !Number.isInteger(minIdleMs) || minIdleMs < COLD_WAKE_MIN_IDLE_MIN_MS || minIdleMs > COLD_WAKE_MIN_IDLE_MAX_MS) {
      throw new ContextPolicyError(`${where}.coldWakeHandoff.minIdleMs must be an integer from ${COLD_WAKE_MIN_IDLE_MIN_MS} to ${COLD_WAKE_MIN_IDLE_MAX_MS}`);
    }
    if (typeof minContextTokens !== "number" || !Number.isInteger(minContextTokens) || minContextTokens < COLD_WAKE_MIN_CONTEXT_MIN_TOKENS || minContextTokens > COLD_WAKE_MIN_CONTEXT_MAX_TOKENS) {
      throw new ContextPolicyError(`${where}.coldWakeHandoff.minContextTokens must be an integer from ${COLD_WAKE_MIN_CONTEXT_MIN_TOKENS} to ${COLD_WAKE_MIN_CONTEXT_MAX_TOKENS}`);
    }
    policy.coldWakeHandoff = { minIdleMs, minContextTokens };
  }
  if (value.asleepMailBatchMs !== undefined) {
    const n = value.asleepMailBatchMs;
    if (typeof n !== "number" || !Number.isInteger(n) || n < ASLEEP_MAIL_BATCH_MIN_MS || n > ASLEEP_MAIL_BATCH_MAX_MS) {
      throw new ContextPolicyError(`${where}.asleepMailBatchMs must be an integer from ${ASLEEP_MAIL_BATCH_MIN_MS} to ${ASLEEP_MAIL_BATCH_MAX_MS}`);
    }
    policy.asleepMailBatchMs = n;
  }
  return policy;
}

export interface ContextPolicyParts {
  base: ContextPolicy;
  labs: ContextPolicy;
}

export function splitContextPolicy(policy: ContextPolicy | null | undefined): ContextPolicyParts {
  const base: ContextPolicy = {};
  const labs: ContextPolicy = {};
  if (!policy) return { base, labs };
  if (policy.window !== undefined) base.window = policy.window;
  if (policy.autoCompactWindow !== undefined) base.autoCompactWindow = policy.autoCompactWindow;
  if (policy.autoCompactPercent !== undefined) base.autoCompactPercent = policy.autoCompactPercent;
  if (policy.coldWakeHandoff !== undefined) labs.coldWakeHandoff = { ...policy.coldWakeHandoff };
  if (policy.asleepMailBatchMs !== undefined) labs.asleepMailBatchMs = policy.asleepMailBatchMs;
  return { base, labs };
}

function policyBlockOf(
  v: unknown,
  where: string,
  parsePolicy: (raw: unknown, where: string) => ContextPolicy,
): ContextPolicyConfig {
  if (v === undefined) return {};
  if (v === null || typeof v !== "object" || Array.isArray(v)) throw new ContextPolicyError(`${where} must be an object`);
  const value = v as Record<string, unknown>;
  const config: ContextPolicyConfig = {};
  if (value.default !== undefined) config.default = parsePolicy(value.default, `${where}.default`);
  if (value.roles !== undefined) {
    if (value.roles === null || typeof value.roles !== "object" || Array.isArray(value.roles)) {
      throw new ContextPolicyError(`${where}.roles must be an object`);
    }
    const roles: Partial<Record<ContextRole, ContextPolicy>> = {};
    for (const [role, policy] of Object.entries(value.roles as Record<string, unknown>)) {
      if (!isContextRole(role)) throw new ContextPolicyError(`${where}.roles.${role} is not a role (${CONTEXT_ROLES.join("|")})`);
      roles[role] = parsePolicy(policy, `${where}.roles.${role}`);
    }
    config.roles = roles;
  }
  if (value.workspaces !== undefined) {
    if (value.workspaces === null || typeof value.workspaces !== "object" || Array.isArray(value.workspaces)) {
      throw new ContextPolicyError(`${where}.workspaces must be an object`);
    }
    const workspaces: Record<string, ContextPolicy> = {};
    for (const [id, policy] of Object.entries(value.workspaces as Record<string, unknown>)) {
      if (!validWorkspaceId(id)) throw new ContextPolicyError(`${where}.workspaces.${id} is not a valid workspace id`);
      workspaces[id] = parsePolicy(policy, `${where}.workspaces.${id}`);
    }
    config.workspaces = workspaces;
  }
  return config;
}

function mergePolicy(a: ContextPolicy | undefined, b: ContextPolicy | undefined): ContextPolicy | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return { ...a, ...b };
}

function mergeConfigs(base: ContextPolicyConfig, labs: ContextPolicyConfig): ContextPolicyConfig {
  const config: ContextPolicyConfig = {};
  const defaults = mergePolicy(base.default, labs.default);
  if (defaults !== undefined) config.default = defaults;
  if (base.roles !== undefined || labs.roles !== undefined) {
    const roles: Partial<Record<ContextRole, ContextPolicy>> = {};
    for (const role of CONTEXT_ROLES) {
      const merged = mergePolicy(base.roles?.[role], labs.roles?.[role]);
      if (merged !== undefined) roles[role] = merged;
    }
    config.roles = roles;
  }
  if (base.workspaces !== undefined || labs.workspaces !== undefined) {
    const workspaces: Record<string, ContextPolicy> = {};
    for (const id of new Set([...Object.keys(base.workspaces ?? {}), ...Object.keys(labs.workspaces ?? {})])) {
      const merged = mergePolicy(
        base.workspaces && Object.hasOwn(base.workspaces, id) ? base.workspaces[id] : undefined,
        labs.workspaces && Object.hasOwn(labs.workspaces, id) ? labs.workspaces[id] : undefined,
      );
      if (merged !== undefined) workspaces[id] = merged;
    }
    config.workspaces = workspaces;
  }
  return config;
}

export function contextPolicyConfigOf(raw: Record<string, unknown>, onUnknownKey?: UnknownContextPolicyKey): ContextPolicyConfig {
  const base = policyBlockOf(raw.contextPolicy, "config: contextPolicy", (policy, where) => contextPolicyOf(policy, where, onUnknownKey));
  const labsWhere = `config: ${CONTEXT_POLICY_LABS_CONFIG_KEY}`;
  const labs = policyBlockOf(raw[CONTEXT_POLICY_LABS_CONFIG_KEY], labsWhere, (policy, where) => {
    const parts = splitContextPolicy(contextPolicyOf(policy, where, onUnknownKey));
    for (const key of Object.keys(parts.base)) {
      const path = `${where}.${key}`;
      if (onUnknownKey) onUnknownKey(path);
      else throw new ContextPolicyError(`${path} belongs in contextPolicy, not ${CONTEXT_POLICY_LABS_CONFIG_KEY}`);
    }
    return parts.labs;
  });
  return mergeConfigs(base, labs);
}

export function asleepMailBatchConfigured(config: ContextPolicyConfig): boolean {
  if (config.default?.asleepMailBatchMs !== undefined) return true;
  if (Object.values(config.roles ?? {}).some((policy) => policy?.asleepMailBatchMs !== undefined)) return true;
  return Object.values(config.workspaces ?? {}).some((policy) => policy.asleepMailBatchMs !== undefined);
}

function isEmpty(policy: ContextPolicy | null | undefined): boolean {
  return !policy || Object.keys(policy).length === 0;
}

function scopedPolicy(config: ContextPolicyConfig, scope: ContextPolicyScope): ContextPolicy | undefined {
  if (scope === null) return config.default;
  if ("role" in scope) return config.roles?.[scope.role];
  return workspacePolicy(config, scope.workspace);
}

function clonePolicy(policy: ContextPolicy): ContextPolicy {
  return {
    ...policy,
    ...(policy.coldWakeHandoff ? { coldWakeHandoff: { ...policy.coldWakeHandoff } } : {}),
  };
}

export function storedContextPolicy(config: ContextPolicyConfig, scope: ContextPolicyScope): ContextPolicy | null {
  const policy = scopedPolicy(config, scope);
  return isEmpty(policy) ? null : clonePolicy(policy!);
}

export function roleUsesBuiltinPolicy(config: ContextPolicyConfig, role: ContextRole): boolean {
  return isEmpty(splitContextPolicy(config.roles?.[role]).base);
}

export function roleContextPolicy(config: ContextPolicyConfig, role: ContextRole, launch: ClaudeLaunchFacts = NO_LAUNCH_FACTS): ContextPolicy {
  const { base, labs } = splitContextPolicy(config.roles?.[role]);
  if (!isEmpty(base)) return { ...base, ...labs };
  const lower = [config.default?.autoCompactWindow, launch.homeAutoCompactWindow ?? undefined, launch.envAutoCompactWindow ?? undefined].filter((n): n is number => typeof n === "number");
  return { autoCompactWindow: Math.min(builtinRoleContextPolicy(role, launch).autoCompactWindow!, ...lower), ...labs };
}

export function effectiveContextPolicy(config: ContextPolicyConfig, workspace: string | null, role: ContextRole | null = null, launch: ClaudeLaunchFacts = NO_LAUNCH_FACTS): ContextPolicy {
  return {
    ...(config.default ?? {}),
    ...(role === null ? {} : roleContextPolicy(config, role, launch)),
    ...(workspace === null ? {} : (workspacePolicy(config, workspace) ?? {})),
  };
}

export function sameContextPolicy(a: ContextPolicy | null, b: ContextPolicy | null): boolean {
  return (a?.window ?? null) === (b?.window ?? null)
    && (a?.autoCompactWindow ?? null) === (b?.autoCompactWindow ?? null)
    && (a?.autoCompactPercent ?? null) === (b?.autoCompactPercent ?? null)
    && (a?.coldWakeHandoff?.minIdleMs ?? null) === (b?.coldWakeHandoff?.minIdleMs ?? null)
    && (a?.coldWakeHandoff?.minContextTokens ?? null) === (b?.coldWakeHandoff?.minContextTokens ?? null)
    && (a?.asleepMailBatchMs ?? null) === (b?.asleepMailBatchMs ?? null);
}

function projectConfig(config: ContextPolicyConfig, pick: (policy: ContextPolicy) => ContextPolicy): ContextPolicyConfig {
  const out: ContextPolicyConfig = {};
  if (config.default) {
    const picked = pick(config.default);
    if (!isEmpty(picked)) out.default = picked;
  }
  const roles: Partial<Record<ContextRole, ContextPolicy>> = {};
  for (const role of CONTEXT_ROLES) {
    const policy = config.roles?.[role];
    if (!policy) continue;
    const picked = pick(policy);
    if (!isEmpty(picked)) roles[role] = picked;
  }
  if (Object.keys(roles).length > 0) out.roles = roles;
  const workspaces: Record<string, ContextPolicy> = {};
  for (const [id, policy] of Object.entries(config.workspaces ?? {})) {
    const picked = pick(policy);
    if (!isEmpty(picked)) workspaces[id] = picked;
  }
  if (Object.keys(workspaces).length > 0) out.workspaces = workspaces;
  return out;
}

function writeConfigBlock(raw: Record<string, unknown>, key: string, block: ContextPolicyConfig): void {
  if (Object.keys(block).length === 0) delete raw[key];
  else raw[key] = block;
}

export function writeContextPolicy(configPath: string, scope: ContextPolicyScope, policy: ContextPolicy | null): ContextPolicyConfig {
  if (scope !== null && "workspace" in scope && !validWorkspaceId(scope.workspace)) throw new ContextPolicyError(`contextPolicy: '${scope.workspace}' is not a valid workspace id`);
  if (scope !== null && "role" in scope && !isContextRole(scope.role)) throw new ContextPolicyError(`contextPolicy: '${String(scope.role)}' is not a role`);
  let raw: Record<string, unknown> = {};
  if (existsSync(configPath)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(configPath, "utf8"));
    } catch (err) {
      throw new ContextPolicyError(`config: ${configPath} is not valid json: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new ContextPolicyError(`config: ${configPath} must contain a json object`);
    }
    raw = parsed as Record<string, unknown>;
  }
  const current = contextPolicyConfigOf(raw, () => undefined);
  const next: ContextPolicyConfig = { ...current, roles: { ...(current.roles ?? {}) }, workspaces: { ...(current.workspaces ?? {}) } };
  if (scope === null) {
    if (isEmpty(policy)) delete next.default;
    else next.default = clonePolicy(policy!);
  } else if ("role" in scope) {
    if (isEmpty(policy)) delete next.roles![scope.role];
    else next.roles![scope.role] = clonePolicy(policy!);
  } else if (isEmpty(policy)) {
    delete next.workspaces![scope.workspace];
  } else {
    next.workspaces![scope.workspace] = clonePolicy(policy!);
  }
  if (Object.keys(next.roles!).length === 0) delete next.roles;
  if (Object.keys(next.workspaces!).length === 0) delete next.workspaces;
  writeConfigBlock(raw, "contextPolicy", projectConfig(next, (policy) => splitContextPolicy(policy).base));
  writeConfigBlock(raw, CONTEXT_POLICY_LABS_CONFIG_KEY, projectConfig(next, (policy) => splitContextPolicy(policy).labs));
  const tmp = `${configPath}.${process.pid}.tmp`;
  mkdirSync(dirname(configPath), { recursive: true });
  writeFileSync(tmp, `${JSON.stringify(raw, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, configPath);
  return next;
}

export function workspaceOfTags(tags: readonly string[]): string | null {
  const tag = tags.find((t) => t.startsWith(WORKSPACE_TAG_PREFIX) && validWorkspaceId(t.slice(WORKSPACE_TAG_PREFIX.length)));
  return tag ? tag.slice(WORKSPACE_TAG_PREFIX.length) : null;
}

export function roleOfTags(tags: readonly string[]): ContextRole | null {
  const tag = tags.find((t) => t.startsWith(ROLE_TAG_PREFIX) && isContextRole(t.slice(ROLE_TAG_PREFIX.length)));
  return tag ? (tag.slice(ROLE_TAG_PREFIX.length) as ContextRole) : null;
}

export function contextPolicyFacts(policy: ContextPolicy, launch: ClaudeLaunchFacts = NO_LAUNCH_FACTS): ContextPolicyFacts {
  const windowTokens = policy.window ? CONTEXT_WINDOW_TOKENS[policy.window] : null;
  const autoCompactWindow = policy.window === "200k"
    ? Math.min(policy.autoCompactWindow ?? CONTEXT_WINDOW_TOKENS["200k"], CONTEXT_WINDOW_TOKENS["200k"])
    : (policy.autoCompactWindow ?? null);
  const autoCompactPercent = policy.autoCompactPercent ?? null;
  let thresholdTokens: number | null = null;
  if (autoCompactWindow !== null) {
    const reserve = Math.min(launch.maxOutputTokens ?? CLAUDE_AUTO_COMPACT_OUTPUT_RESERVE, CLAUDE_AUTO_COMPACT_OUTPUT_RESERVE);
    const effective = (windowTokens === null ? autoCompactWindow : Math.min(autoCompactWindow, windowTokens)) - reserve;
    const buffered = effective - CLAUDE_AUTO_COMPACT_SUMMARY_BUFFER;
    thresholdTokens = autoCompactPercent === null ? buffered : Math.min(Math.floor(effective * (autoCompactPercent / 100)), buffered);
  }
  return { window: policy.window ?? null, windowTokens, autoCompactWindow, autoCompactPercent, thresholdTokens };
}

export function modelForWindow(model: string, window: ContextWindow): string {
  const base = model.replace(/\[1m\]/giu, "").trim();
  return window === "1m" ? `${base}[1m]` : base;
}

export function argValue(args: readonly string[], flag: string): string | undefined {
  let value: string | undefined;
  args.forEach((arg, i) => {
    if (arg === flag && i + 1 < args.length) value = args[i + 1];
    else if (arg.startsWith(`${flag}=`)) value = arg.slice(flag.length + 1);
  });
  return value;
}

function claudeHomeSettings(env: Record<string, string | undefined>): Record<string, unknown> {
  const home = env.CLAUDE_CONFIG_DIR && env.CLAUDE_CONFIG_DIR.length > 0 ? env.CLAUDE_CONFIG_DIR : join(env.HOME ?? homedir(), ".claude");
  try {
    const parsed = JSON.parse(readFileSync(join(home, "settings.json"), "utf8")) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

export function claudeHomeModel(env: Record<string, string | undefined>): string | undefined {
  const model = claudeHomeSettings(env).model;
  return typeof model === "string" && model.trim().length > 0 ? model.trim() : undefined;
}

export function claudeLaunchFacts(env: Record<string, string | undefined>): ClaudeLaunchFacts {
  const window = claudeHomeSettings(env).autoCompactWindow;
  const maxOutput = Number(env.CLAUDE_CODE_MAX_OUTPUT_TOKENS);
  return {
    homeAutoCompactWindow: typeof window === "number" && Number.isFinite(window) && window > 0 ? window : null,
    envAutoCompactWindow: claudeEnvAutoCompactWindow(env[CLAUDE_CONTEXT_ENV.autoCompactWindow]),
    maxOutputTokens: Number.isInteger(maxOutput) && maxOutput > 0 ? maxOutput : null,
  };
}

export interface ClaudeContextLaunch {
  modelArgs: string[];
  env: Record<string, string>;
  unset: string[];
}

export function claudeContextLaunch(
  policy: ContextPolicy,
  args: readonly string[],
  env: Record<string, string | undefined>,
  beeEnv: Record<string, string> | null,
): ClaudeContextLaunch {
  const pinned = new Set(Object.keys(beeEnv ?? {}));
  const out: ClaudeContextLaunch = { modelArgs: [], env: {}, unset: [] };
  const set = (key: string, value: string): void => { if (!pinned.has(key)) out.env[key] = value; };
  const facts = contextPolicyFacts(policy);
  if (policy.window) {
    const base = argValue(args, "--model") ?? claudeHomeModel(env) ?? CLAUDE_HOME_DEFAULT_MODEL;
    out.modelArgs = ["--model", modelForWindow(base, policy.window)];
    if (policy.window === "200k") set(CLAUDE_CONTEXT_ENV.disable1m, "1");
    else if (!pinned.has(CLAUDE_CONTEXT_ENV.disable1m)) out.unset.push(CLAUDE_CONTEXT_ENV.disable1m);
  }
  if (facts.autoCompactWindow !== null) set(CLAUDE_CONTEXT_ENV.autoCompactWindow, String(facts.autoCompactWindow));
  if (facts.autoCompactPercent !== null) set(CLAUDE_CONTEXT_ENV.autoCompactPercent, String(facts.autoCompactPercent));
  return out;
}
