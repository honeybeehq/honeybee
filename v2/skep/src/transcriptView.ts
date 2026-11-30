import type { TranscriptProjectedEvent } from "../../adapters/src/transcript.ts";
import { bold, cyan, dim, displayWidth, green, red, yellow } from "../../cli/src/style.ts";
import type { Row } from "./transcript.ts";

export function wrapText(text: string, width: number): string[] {
  const out: string[] = [];
  const room = Math.max(1, width);
  for (const paragraph of text.replace(/\r/g, "").replace(/\t/g, "  ").split("\n")) {
    if (paragraph.length === 0) {
      out.push("");
      continue;
    }
    let line = "";
    let lineWidth = 0;
    for (const word of paragraph.split(/(\s+)/)) {
      if (word.length === 0) continue;
      const wordWidth = displayWidth(word);
      if (lineWidth + wordWidth <= room) {
        line += word;
        lineWidth += wordWidth;
        continue;
      }
      if (/^\s+$/.test(word)) {
        out.push(line);
        line = "";
        lineWidth = 0;
        continue;
      }
      if (lineWidth > 0) out.push(line);
      line = "";
      lineWidth = 0;
      for (const char of word) {
        const charWidth = displayWidth(char);
        if (lineWidth + charWidth > room) {
          out.push(line);
          line = "";
          lineWidth = 0;
        }
        line += char;
        lineWidth += charWidth;
      }
    }
    out.push(line);
  }
  return out;
}

function oneLine(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function inputSummary(input: unknown): string {
  if (input === undefined || input === null) return "";
  if (typeof input === "string") return oneLine(input, 100);
  if (typeof input !== "object") return String(input);
  const record = input as Record<string, unknown>;
  for (const key of ["command", "file_path", "path", "pattern", "query", "url", "description", "prompt"]) {
    const value = record[key];
    if (typeof value === "string" && value.length > 0) return oneLine(value, 100);
  }
  return oneLine(JSON.stringify(input), 100);
}

function lineCount(text: string | undefined): number {
  return text === undefined || text.length === 0 ? 0 : text.split("\n").length;
}

export function eventLines(event: TranscriptProjectedEvent, width: number): string[] {
  switch (event.kind) {
    case "message": {
      if (event.role === "user") return [cyan(bold("› you")), ...wrapText(event.text, width - 2).map((line) => `  ${line}`)];
      if (event.role === "assistant") return wrapText(event.text, width);
      return wrapText(event.text, width - 2).map((line) => dim(`  ${line}`));
    }
    case "thinking":
      return event.redacted || !event.text ? [dim("  thinking…")] : [dim(`  thinking: ${oneLine(event.text, Math.max(20, width - 14))}`)];
    case "tool_call":
      return [dim(`  ▸ ${event.name} ${inputSummary(event.input)}`)];
    case "tool_result": {
      const images = event.images?.length ? `, ${event.images.length} image${event.images.length === 1 ? "" : "s"}` : "";
      const lines = lineCount(event.output);
      return [event.isError ? red(`    ✗ ${event.name ?? "tool"} failed: ${oneLine(event.output ?? "", Math.max(20, width - 20))}`) : dim(`    ✓ ${event.name ?? "result"} (${lines} line${lines === 1 ? "" : "s"}${images})`)];
    }
    case "shell":
      if (event.status === "started") return [dim(`  $ ${oneLine(event.command ?? "", Math.max(20, width - 4))}`)];
      return [event.exitCode !== undefined && event.exitCode !== 0 ? red(`    exit ${event.exitCode}`) : dim("    done")];
    case "file_edit":
      return event.files.map((file) => dim(`  ✎ ${file.path}${file.addedLines !== undefined ? ` ${green(`+${file.addedLines}`)}` : ""}${file.removedLines !== undefined ? ` ${red(`-${file.removedLines}`)}` : ""}`));
    case "web_search":
      return [dim(`  ⌕ ${oneLine(event.query ?? "", Math.max(20, width - 4))}`)];
    case "interrupt":
      return [yellow("  — interrupted —")];
    case "compaction":
      return [dim("  — context compacted —")];
    case "turn_end":
      return event.interrupted ? [yellow("  — turn interrupted —"), ""] : [""];
    case "turn_start":
    case "token_usage":
    case "quota":
    case "unknown":
      return [];
  }
}

export function rowLines(rows: readonly Row[], width: number): string[] {
  const lines: string[] = [];
  for (const row of rows) for (const event of row.events) lines.push(...eventLines(event, width));
  return lines;
}
