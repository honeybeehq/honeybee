import type { TranscriptProjectedEvent } from "../../adapters/src/transcript.ts";
import { bold, cyan, dim, displayWidth, green, red, yellow } from "../../cli/src/style.ts";
import type { Row } from "./transcript.ts";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export const PREVIEW_LINES = 4;
export const ERROR_PREVIEW_LINES = 8;
export const DIFF_PREVIEW_LINES = 8;

export function clean(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, "  ")
    .replace(/\x1b(?:\[[0-?]*[ -\/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[PX^_][^\x1b]*\x1b\\|[ -\/]*[0-~])?/g, "")
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, "");
}

export function wrapText(text: string, width: number): string[] {
  const out: string[] = [];
  const room = Math.max(1, width);
  for (const paragraph of clean(text).split("\n")) {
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
      for (const { segment } of graphemes.segment(word)) {
        const segmentWidth = displayWidth(segment);
        if (lineWidth + segmentWidth > room && lineWidth > 0) {
          out.push(line);
          line = "";
          lineWidth = 0;
        }
        line += segment;
        lineWidth += segmentWidth;
      }
    }
    out.push(line);
  }
  return out;
}

function clip(text: string, width: number): string {
  if (displayWidth(text) <= width) return text;
  let out = "";
  let used = 0;
  for (const { segment } of graphemes.segment(text)) {
    const size = displayWidth(segment);
    if (used + size > width - 1) break;
    out += segment;
    used += size;
  }
  return `${out}…`;
}

function oneLine(text: string, max: number): string {
  return clip(clean(text).replace(/\s+/g, " ").trim(), Math.max(8, max));
}

function inputSummary(input: unknown, max: number): string {
  if (input === undefined || input === null) return "";
  if (typeof input === "string") return oneLine(input, max);
  if (typeof input !== "object") return String(input);
  const record = input as Record<string, unknown>;
  for (const key of ["command", "file_path", "path", "pattern", "query", "url", "description", "prompt"]) {
    const value = record[key];
    if (typeof value === "string" && value.length > 0) return oneLine(value, max);
  }
  return oneLine(JSON.stringify(input), max);
}

function bodyLines(text: string): string[] {
  const lines = clean(text).replace(/\n+$/, "").split("\n");
  return lines.length === 1 && lines[0] === "" ? [] : lines;
}

export interface RenderOptions {
  width: number;
  expanded: boolean;
}

export class TranscriptRenderer {
  private readonly toolNames = new Map<string, string>();
  private readonly shellsStarted = new Set<string>();
  private last: "none" | "user" | "assistant" | "step" | "blank" = "none";
  private readonly options: RenderOptions;

  constructor(options: RenderOptions) {
    this.options = options;
  }

  rows(rows: readonly Row[]): string[] {
    const lines: string[] = [];
    for (const row of rows) for (const event of row.events) lines.push(...this.event(event));
    return lines;
  }

  private gap(lines: string[]): void {
    if (this.last !== "none" && this.last !== "blank") lines.push("");
  }

  private block(output: string, gutter: string, limit: number, colour: (line: string) => string = dim, end: "head" | "tail" = "head"): string[] {
    const width = this.options.width;
    const lines = bodyLines(output);
    if (lines.length === 0) return [];
    const room = Math.max(10, width - gutter.length);
    if (this.options.expanded) return lines.flatMap((line) => wrapText(line, room).map((part) => colour(`${gutter}${part}`)));
    const hidden = lines.length - limit;
    const more = (where: string): string => dim(`${gutter}… ${hidden} ${where} line${hidden === 1 ? "" : "s"} · Ctrl-O shows all`);
    if (end === "tail") {
      const shown = lines.slice(-limit).map((line) => colour(`${gutter}${clip(line, room)}`));
      return hidden > 0 ? [more("earlier"), ...shown] : shown;
    }
    const shown = lines.slice(0, limit).map((line) => colour(`${gutter}${clip(line, room)}`));
    return hidden > 0 ? [...shown, more("more")] : shown;
  }

  private diff(text: string): string[] {
    const colour = (line: string): string => {
      const body = line.replace(/^ {6}/, "");
      if (body.startsWith("+") && !body.startsWith("+++")) return green(line);
      if (body.startsWith("-") && !body.startsWith("---")) return red(line);
      return dim(line);
    };
    return this.block(text, "      ", DIFF_PREVIEW_LINES, colour);
  }

  event(event: TranscriptProjectedEvent): string[] {
    const width = this.options.width;
    const lines: string[] = [];
    switch (event.kind) {
      case "message": {
        if (event.role === "user") {
          if (this.last !== "none") lines.push(dim("─".repeat(Math.max(4, width))));
          lines.push(cyan(bold("› you")), ...wrapText(event.text, width - 2).map((line) => `  ${line}`));
          this.last = "user";
          return lines;
        }
        this.gap(lines);
        if (event.role === "assistant") lines.push(...wrapText(event.text, width));
        else lines.push(...wrapText(event.text, width - 2).map((line) => dim(`  ${line}`)));
        this.last = "assistant";
        return lines;
      }
      case "thinking":
        if (this.last === "assistant") lines.push("");
        lines.push(event.redacted || !event.text ? dim("  ∴ thinking…") : dim(`  ∴ ${oneLine(event.text, width - 4)}`));
        this.last = "step";
        return lines;
      case "tool_call":
        if (this.last === "assistant") lines.push("");
        this.toolNames.set(event.callId, event.name);
        lines.push(dim(`  ▸ ${event.name} ${inputSummary(event.input, width - event.name.length - 6)}`));
        this.last = "step";
        return lines;
      case "tool_result": {
        const name = event.name ?? this.toolNames.get(event.callId) ?? "tool";
        const output = event.output ?? "";
        const count = bodyLines(output).length;
        const images = event.images?.length ? ` · ${event.images.map((image) => `${image.mimeType.replace("image/", "")} image, ${formatBytes(Number(image.data))}`).join(", ")} (not shown in a terminal)` : "";
        if (event.isError) {
          lines.push(red(`    ✗ ${name} failed${count > 1 ? ` (${count} lines)` : ""}`), ...this.block(output, "      ", ERROR_PREVIEW_LINES, red, "tail"));
        } else {
          lines.push(dim(`    ✓ ${name}${count > 0 ? ` · ${count} line${count === 1 ? "" : "s"}` : ""}${images}`), ...this.block(output, "      ", PREVIEW_LINES));
        }
        this.last = "step";
        return lines;
      }
      case "shell": {
        if (this.last === "assistant") lines.push("");
        if (event.status === "started") {
          this.shellsStarted.add(event.callId);
          lines.push(dim(`  $ ${oneLine(event.command ?? "", width - 4)}`));
          this.last = "step";
          return lines;
        }
        if (!this.shellsStarted.has(event.callId)) lines.push(dim(`  $ ${oneLine(event.command ?? "", width - 4)}`));
        const failed = event.exitCode !== undefined && event.exitCode !== 0;
        const took = event.durationMs !== undefined ? ` · ${(event.durationMs / 1000).toFixed(1)} s` : "";
        const output = [event.stdout, event.stderr].filter((part): part is string => typeof part === "string" && part.length > 0).join("\n");
        lines.push(failed ? red(`    ✗ exit ${event.exitCode}${took}`) : dim(`    ✓ done${took}`));
        lines.push(...this.block(output, "      ", failed ? ERROR_PREVIEW_LINES : PREVIEW_LINES, failed ? red : dim, failed ? "tail" : "head"));
        this.last = "step";
        return lines;
      }
      case "file_edit":
        if (this.last === "assistant") lines.push("");
        for (const file of event.files) {
          const counts = `${file.addedLines !== undefined ? ` ${green(`+${file.addedLines}`)}` : ""}${file.removedLines !== undefined ? ` ${red(`-${file.removedLines}`)}` : ""}`;
          lines.push(`${dim(`  ✎ ${file.changeKind ? `${file.changeKind} ` : ""}${file.path}`)}${counts}`);
          if (file.diff) lines.push(...this.diff(file.diff));
        }
        this.last = "step";
        return lines;
      case "web_search":
        if (this.last === "assistant") lines.push("");
        lines.push(dim(`  ⌕ ${oneLine(event.query ?? "", width - 4)}`));
        this.last = "step";
        return lines;
      case "interrupt":
        lines.push(yellow("  — interrupted —"));
        this.last = "step";
        return lines;
      case "compaction":
        lines.push(dim("  — context compacted —"));
        this.last = "step";
        return lines;
      case "turn_end":
        if (event.interrupted) lines.push(yellow("  — turn interrupted —"));
        return lines;
      case "turn_start":
      case "token_usage":
      case "quota":
      case "unknown":
        return lines;
    }
  }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes)) return "size unknown";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

export function rowLines(rows: readonly Row[], width: number, expanded = false): string[] {
  return new TranscriptRenderer({ width, expanded }).rows(rows);
}

export function eventLines(event: TranscriptProjectedEvent, width: number): string[] {
  return new TranscriptRenderer({ width, expanded: false }).event(event);
}
