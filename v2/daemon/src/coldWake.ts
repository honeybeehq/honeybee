import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { join } from "node:path";

const CONTEXT_TOKENS_TAIL_BYTES = 256 * 1024;
const COMPACT_SUMMARY_TAIL_BYTES = 2 * 1024 * 1024;
const COMPACT_SUMMARY_PREFIX = "This session is being continued from a previous conversation";

export function readFileRange(path: string, start: number, length: number): Buffer {
  const buf = Buffer.alloc(length);
  let filled = 0;
  const fd = openSync(path, "r");
  try {
    while (filled < length) {
      const read = readSync(fd, buf, filled, length - filled, start + filled);
      if (read === 0) break;
      filled += read;
    }
  } finally {
    closeSync(fd);
  }
  return buf.subarray(0, filled);
}

function readTailLines(path: string, maxBytes: number): string[] {
  if (!existsSync(path)) return [];
  const size = statSync(path).size;
  if (size <= 0) return [];
  const start = Math.max(0, size - maxBytes);
  let text = readFileRange(path, start, size - start).toString("utf8");
  if (start > 0) {
    const nl = text.indexOf("\n");
    text = nl < 0 ? "" : text.slice(nl + 1);
  }
  return text.split("\n").filter((line) => line.length > 0);
}

function finiteNonNegInt(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function asObj(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function extractMessageText(message: Record<string, unknown> | null): string {
  if (!message) return "";
  const content = message.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const item of content) {
    const block = asObj(item);
    if (block?.type === "text" && typeof block.text === "string") parts.push(block.text);
  }
  return parts.join("\n");
}

export function coldWakeHandoffKey(beeId: string, generation: number): string {
  return `cold-wake:${beeId}:g${generation}`;
}

export function readLastContextTokens(harness: string, logPath: string | null): number | null {
  if (!logPath) return null;
  let lines: string[];
  try {
    lines = readTailLines(logPath, CONTEXT_TOKENS_TAIL_BYTES);
  } catch {
    return null;
  }
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    let row: Record<string, unknown> | null;
    try {
      row = asObj(JSON.parse(lines[i]!));
    } catch {
      continue;
    }
    if (!row) continue;
    if (row.type === "system" && row.subtype === "compact_boundary") {
      const meta = asObj(row.compact_metadata) ?? asObj(row.compactMetadata);
      const post = finiteNonNegInt(meta?.post_tokens ?? meta?.postTokens);
      if (post !== null) return post;
      continue;
    }
    if (row.type === "assistant" && row.isSidechain !== true) {
      const usage = asObj(asObj(row.message)?.usage);
      const input = finiteNonNegInt(usage?.input_tokens);
      if (input !== null) {
        const read = finiteNonNegInt(usage?.cache_read_input_tokens) ?? 0;
        const write = finiteNonNegInt(usage?.cache_creation_input_tokens) ?? 0;
        return input + read + write;
      }
      continue;
    }
    if (harness !== "claude") {
      const direct = finiteNonNegInt(row.contextInputTokens);
      if (direct !== null) return direct;
      const usage = asObj(row.usage) ?? asObj(asObj(row.info)?.last_token_usage);
      const input = finiteNonNegInt(usage?.input_tokens);
      if (input !== null) {
        const read = finiteNonNegInt(usage?.cached_input_tokens ?? usage?.cache_read_input_tokens) ?? 0;
        const write = finiteNonNegInt(usage?.cache_creation_input_tokens) ?? 0;
        return input + read + write;
      }
    }
  }
  return null;
}

export function readLatestCompactSummary(logPath: string | null, maxTailBytes = COMPACT_SUMMARY_TAIL_BYTES): string | null {
  if (!logPath) return null;
  let lines: string[];
  try {
    lines = readTailLines(logPath, maxTailBytes);
  } catch {
    return null;
  }
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    let row: Record<string, unknown> | null;
    try {
      row = asObj(JSON.parse(lines[i]!));
    } catch {
      continue;
    }
    if (!row || row.type !== "user" || row.isSidechain === true) continue;
    const text = extractMessageText(asObj(row.message));
    if (!text.trim()) continue;
    if (row.isCompactSummary === true || (row.isSynthetic === true && text.trimStart().startsWith(COMPACT_SUMMARY_PREFIX))) {
      return text.trim();
    }
  }
  return null;
}

export function newestSegmentCompactSummary(segments: ReadonlyArray<{ ordinal: number; path: string | null }>): string | null {
  let newest: { ordinal: number; path: string | null } | null = null;
  for (const segment of segments) if (newest === null || segment.ordinal > newest.ordinal) newest = segment;
  return newest?.path ? readLatestCompactSummary(newest.path) : null;
}

export function readChampionMemory(cwd: string, maxChars = 8_000): string | null {
  if (!cwd) return null;
  const path = join(cwd, "MEMORY.md");
  try {
    if (!existsSync(path)) return null;
    const raw = readFileSync(path, "utf8").trim();
    if (!raw) return null;
    return raw.length <= maxChars ? raw : `${raw.slice(0, maxChars - 1)}…`;
  } catch {
    return null;
  }
}
