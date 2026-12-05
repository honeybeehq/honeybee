export interface ToolOutput {
  text: string;
  exitCode: number | null;
  summary?: string;
  notes?: string[];
  failed?: boolean;
  details?: string;
}

const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IDENTITY = ["title", "name", "label", "handle"];

export type Resolve = (ref: string) => string | null;
const FIRST_KEYS = ["title", "handle", "label", "name", "status", "state", "lifecycle", "runtime", "working", "outcome", "verdict", "decision", "message", "error", "reason", "summary", "claim", "path", "version", "count", "total"];

function machineValue(value: string): boolean {
  return UUID_LIKE.test(value) || value.startsWith("apiary://") || /^[0-9a-f]{32,}$/.test(value) || /^[a-z]+-[0-9a-f]{12,}$/.test(value);
}

export function machineKey(key: string, value: unknown): boolean {
  if (/(^id$|Id$|Ids$|Link$|Key$|^node$|^sha$|Sha$|^cwd$|At$|^ts$)/.test(key)) return true;
  return typeof value === "string" && machineValue(value);
}

interface Pair {
  key: string;
  path: string;
  value: string;
  rank: number;
}

function pairs(record: Record<string, unknown>, parent: string): Pair[] {
  const out: Pair[] = [];
  for (const [key, item] of Object.entries(record)) {
    if (item === null || item === undefined || item === "" || item === false) continue;
    const path = parent ? `${parent}.${key}` : key;
    const first = FIRST_KEYS.indexOf(key);
    const rank = machineKey(key, item) ? 1000 : first >= 0 ? first : 100;
    if (Array.isArray(item)) out.push({ key, path, value: String(item.length), rank: rank + 50 });
    else if (typeof item === "object") {
      if (!parent) for (const inner of pairs(item as Record<string, unknown>, path)) out.push({ ...inner, rank: inner.rank + 10 });
    } else out.push({ key, path, value: String(item).replace(/\s+/g, " "), rank });
  }
  return out;
}

export function summaryOf(value: unknown, resolve: Resolve = () => null): string {
  if (Array.isArray(value)) return `${value.length} item${value.length === 1 ? "" : "s"}`;
  if (value === null || typeof value !== "object") return scalar(value);
  const all = pairs(value as Record<string, unknown>, "");
  const human = all.filter((pair) => pair.rank < 1000);
  const top = human.filter((pair) => !pair.path.includes("."));
  const chosen = (top.length >= 2 ? top : human.length > 0 ? human : all).sort((left, right) => left.rank - right.rank);
  const counts = new Map<string, number>();
  for (const pair of chosen) counts.set(pair.key, (counts.get(pair.key) ?? 0) + 1);
  const seen = new Set<string>();
  const unique = (pair: Pair): boolean => (counts.get(pair.key) ?? 0) === 1;
  const identity = IDENTITY.map((key) => chosen.find((pair) => pair.key === key && unique(pair))).find((pair) => pair !== undefined);
  const named = identity?.key === "handle" ? resolve(identity.value) : identity?.value ?? null;
  const out: string[] = named ? [named] : [];
  for (const pair of chosen) {
    if (IDENTITY.includes(pair.key) && unique(pair)) continue;
    if (seen.has(pair.value) && unique(pair)) continue;
    seen.add(pair.value);
    out.push(`${(counts.get(pair.key) ?? 0) > 1 ? pair.path : pair.key}: ${pair.value}`);
    if (out.length === 6) break;
  }
  return out.join(" · ");
}

const COMMAND_KEYS = ["command", "CommandLine", "cmd"] as const;
const WRAPPER_KEYS = new Set(["type", "output", "output_for_prompt", "exit_code", "exitCode", "command", "stdout", "stderr", "content", "text", "result", "FileContent", "Content", "isError", "is_error", "interrupted", "truncated", "duration_ms", "durationMs"]);
const AGY_RUN = /^Created At: [^\n]*\n(?:Completed At: [^\n]*\n)?Command exited with code (-?\d+)\.[ \t]*\n*(?:Command output:\n)?([\s\S]*)$/;

export function commandOf(input: unknown): string | null {
  if (!input || typeof input !== "object") return null;
  for (const key of COMMAND_KEYS) {
    const value = (input as Record<string, unknown>)[key];
    if (typeof value === "string" && value.trim().length > 0) return value;
  }
  return null;
}

function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  const trimmed = text.trim();
  if (!/^[[{"]/.test(trimmed)) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(trimmed) };
  } catch {
    return { ok: false };
  }
}

function isTextParts(value: unknown): value is Array<{ type: string; text: string }> {
  return Array.isArray(value) && value.length > 0 && value.every((part) => part && typeof part === "object" && (part as { type?: unknown }).type === "text" && typeof (part as { text?: unknown }).text === "string");
}

function exitOf(record: Record<string, unknown>): number | null {
  const value = record.exit_code ?? record.exitCode;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function textOf(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.every((byte) => Number.isInteger(byte) && byte >= 0 && byte < 256)) return Buffer.from(value as number[]).toString("utf8");
  if (isTextParts(value)) return value.map((part) => part.text).join("\n");
  return null;
}

interface Unwrapped {
  text: string;
  used: Set<string>;
}

function statusOf(record: Record<string, unknown>): { exitCode: number | null; notes: string[]; failed: boolean } {
  const notes = [record.truncated === true ? "truncated" : "", record.interrupted === true ? "interrupted" : ""].filter(Boolean);
  if (typeof record.match_count === "number") notes.push(`${record.match_count} match${record.match_count === 1 ? "" : "es"}${typeof record.file_matches === "number" ? ` in ${record.file_matches} file${record.file_matches === 1 ? "" : "s"}` : ""}`);
  return { exitCode: exitOf(record), notes, failed: record.isError === true || record.is_error === true };
}

function joinStreams(first: string, second: string): string {
  if (!first) return second;
  if (!second) return first;
  return `${first}${first.endsWith("\n") ? "" : "\n"}${second}`;
}

function wrapper(record: Record<string, unknown>): Unwrapped | null {
  const keys = Object.keys(record);
  if (keys.length === 0) return null;
  const tagged = typeof record.type === "string" && /^[A-Z][A-Za-z]+$/.test(record.type);
  const plainWrapper = keys.every((key) => WRAPPER_KEYS.has(key));
  if (!tagged && !plainWrapper) return null;
  for (const key of ["FileContent", "Content"]) {
    const inner = record[key];
    if (inner && typeof inner === "object" && typeof (inner as { content?: unknown }).content === "string" && Object.keys(inner).length === 1) return { text: (inner as { content: string }).content, used: new Set([key]) };
  }
  const used = new Set<string>();
  let streams = "";
  for (const key of ["output", "stdout", "stderr"]) {
    const value = textOf(record[key]);
    if (value === null) continue;
    used.add(key);
    streams = joinStreams(streams, value);
  }
  const prompt = textOf(record.output_for_prompt);
  if (prompt !== null) {
    used.add("output_for_prompt");
    if (!streams.trim()) return { text: prompt, used };
    if (prompt.trim() && prompt.trim() !== streams.trim()) used.delete("output_for_prompt");
  }
  if (used.size > 0) return { text: streams, used };
  if (!plainWrapper) return tagged && exitOf(record) !== null ? { text: "", used } : null;
  for (const key of ["content", "text", "result"]) {
    const value = textOf(record[key]);
    if (value !== null) return { text: value, used: new Set([key]) };
  }
  return exitOf(record) !== null ? { text: "", used } : null;
}

function scalar(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string") return value;
  return String(value);
}

export function prettyLines(value: unknown, indent = ""): string[] {
  if (Array.isArray(value)) {
    if (value.length === 0) return [`${indent}(none)`];
    if (value.every((item) => item === null || typeof item !== "object")) {
      const joined = value.map(scalar).join(", ");
      if (!joined.includes("\n") && joined.length <= 100) return [`${indent}${joined}`];
    }
    const out: string[] = [];
    for (const item of value) {
      const inner = item !== null && typeof item === "object" ? prettyLines(item, `${indent}  `) : scalarLines(item, `${indent}  `);
      const first = inner[0] ?? "";
      out.push(`${indent}- ${first.slice(indent.length + 2)}`, ...inner.slice(1));
    }
    return out;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return [`${indent}(empty)`];
    const out: string[] = [];
    for (const [key, item] of entries) {
      if (item !== null && typeof item === "object") {
        const inner = prettyLines(item, `${indent}  `);
        if (inner.length === 1 && Array.isArray(item)) out.push(`${indent}${key}: ${inner[0]!.trimStart()}`);
        else out.push(`${indent}${key}:`, ...inner);
      } else {
        const lines = scalarLines(item, `${indent}  `);
        if (lines.length === 1) out.push(`${indent}${key}: ${lines[0]!.trimStart()}`);
        else out.push(`${indent}${key}:`, ...lines);
      }
    }
    return out;
  }
  return scalarLines(value, indent);
}

function scalarLines(value: unknown, indent: string): string[] {
  return scalar(value).replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n").map((part) => `${indent}${part}`);
}

function readableText(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  for (const part of lines) {
    const parsed = part.length > 1 && /^\s*[[{]/.test(part) ? parseJson(part) : { ok: false as const };
    if (parsed.ok && parsed.value !== null && typeof parsed.value === "object") out.push(...prettyLines(parsed.value));
    else out.push(part);
  }
  return out.join("\n");
}

function jsonLines(text: string): unknown[] | null {
  const lines = text.split(/\r?\n/).filter((part) => part.trim().length > 0);
  if (lines.length === 0) return null;
  const values: unknown[] = [];
  for (const part of lines) {
    const parsed = /^\s*\{/.test(part) ? parseJson(part) : { ok: false as const };
    if (!parsed.ok || parsed.value === null || typeof parsed.value !== "object") return null;
    values.push(parsed.value);
  }
  return values;
}

const STATUS_KEYS = new Set(["exit_code", "exitCode", "isError", "is_error", "truncated", "interrupted"]);

export function humanOutput(raw: string, resolve: Resolve = () => null): ToolOutput {
  let text = raw;
  let exitCode: number | null = null;
  const notes: string[] = [];
  let failed = false;
  let outerSeen = false;
  const details: string[] = [];
  const finish = (out: ToolOutput): ToolOutput => ({ ...out, ...(notes.length > 0 ? { notes } : {}), ...(failed ? { failed } : {}), ...(details.length > 0 ? { details: details.join("\n") } : {}) });
  for (let depth = 0; depth < 4; depth += 1) {
    const parsed = parseJson(text);
    if (!parsed.ok) break;
    const value = parsed.value;
    if (typeof value === "string") {
      text = value;
      continue;
    }
    if (isTextParts(value)) {
      text = value.map((part) => part.text).join("\n");
      continue;
    }
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      const record = value as Record<string, unknown>;
      const status = statusOf(record);
      exitCode = exitCode ?? status.exitCode;
      notes.push(...status.notes);
      if (!outerSeen) failed = status.failed;
      outerSeen = true;
      const unwrapped = wrapper(record);
      if (unwrapped) {
        const rest = Object.fromEntries(Object.entries(record).filter(([key]) => !unwrapped.used.has(key) && (depth > 0 || !STATUS_KEYS.has(key))));
        if (Object.keys(rest).length > 0) details.push(...prettyLines(rest));
        text = unwrapped.text;
        continue;
      }
    }
    if (value !== null && typeof value === "object") return finish({ text: prettyLines(value).join("\n"), exitCode, summary: summaryOf(value, resolve) });
    break;
  }
  const run = AGY_RUN.exec(text.replace(/\r\n?/g, "\n"));
  if (run) {
    exitCode ??= Number(run[1]);
    text = /^\s*No output from the command\.?\s*$/.test(run[2]!) ? "" : run[2]!;
  }
  text = text.replace(/^<workspace_result[^>\n]*>\n?/, "").replace(/\n?<\/workspace_result>\s*$/, "\n");
  if (notes.some((note) => / match(es)? /.test(` ${note} `))) {
    const files = new Set<string>();
    for (const part of text.split("\n")) {
      const hit = /^(.+?):\d+[:-]/.exec(part);
      if (hit) files.add(hit[1]!);
    }
    if (files.size === 0) for (const part of text.split("\n")) if (part.startsWith("/") && !/:\d+[:-]/.test(part) && part.trim().length > 0) files.add(part.trim());
    return finish({ text, exitCode, ...(files.size > 0 ? { summary: [...files].map((file) => file.replace(/%2F/gi, "/")).join(" · ") } : {}) });
  }
  const objects = jsonLines(text);
  return finish({ text: readableText(text), exitCode, ...(objects ? { summary: objects.map((value) => summaryOf(value, resolve)).join(" · ") } : {}) });
}
