import type { TranscriptProjectedEvent } from "../../adapters/src/transcript.ts";
import { line, ownSpan, span, type Line, type Style } from "./term.ts";
import { cellWidth, clipCells, graphemeList, sanitizeBlock, segmentWidth } from "./text.ts";
import type { Row } from "./transcript.ts";

export const PREVIEW_LINES = 4;
export const ERROR_PREVIEW_LINES = 8;
export const DIFF_PREVIEW_LINES = 8;

export function clean(text: string): string {
  return sanitizeBlock(text);
}

export function wrapText(text: string, width: number): string[] {
  const out: string[] = [];
  const room = Math.max(1, width);
  for (const paragraph of clean(text).split("\n")) {
    if (paragraph.length === 0) {
      out.push("");
      continue;
    }
    let current = "";
    let used = 0;
    for (const word of paragraph.split(/(\s+)/)) {
      if (word.length === 0) continue;
      const size = cellWidth(word);
      if (used + size <= room) {
        current += word;
        used += size;
        continue;
      }
      if (/^\s+$/.test(word)) {
        out.push(current);
        current = "";
        used = 0;
        continue;
      }
      if (used > 0) out.push(current);
      current = "";
      used = 0;
      for (const segment of graphemeList(word)) {
        const segmentSize = segmentWidth(segment);
        if (used + segmentSize > room && used > 0) {
          out.push(current);
          current = "";
          used = 0;
        }
        current += segment;
        used += segmentSize;
      }
    }
    out.push(current);
  }
  return out;
}

function oneLine(text: string, max: number): string {
  return clipCells(clean(text).replace(/\s+/g, " ").trim(), Math.max(8, max));
}

function inputSummary(input: unknown, max: number): string {
  if (input === undefined || input === null) return "";
  if (typeof input === "string") return oneLine(input, max);
  if (typeof input !== "object") return oneLine(String(input), max);
  const record = input as Record<string, unknown>;
  for (const key of ["command", "file_path", "path", "pattern", "query", "url", "description", "prompt"]) {
    const value = record[key];
    if (typeof value === "string" && value.length > 0) return oneLine(value, max);
  }
  return oneLine(JSON.stringify(input) ?? "", max);
}

function bodyLines(text: string): string[] {
  const all = clean(text).replace(/\n+$/, "").split("\n");
  return all.length === 1 && all[0] === "" ? [] : all;
}

function name(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0 ? oneLine(value, 60) : fallback;
}

export interface RenderOptions {
  width: number;
  expanded: boolean;
}

export class TranscriptRenderer {
  private readonly toolNames = new Map<string, string>();
  private readonly shellsStarted = new Set<string>();
  private last: "none" | "user" | "assistant" | "step" = "none";
  private readonly options: RenderOptions;

  constructor(options: RenderOptions) {
    this.options = options;
  }

  rows(rows: readonly Row[]): Line[] {
    const out: Line[] = [];
    for (const row of rows) for (const event of row.events) for (const value of this.safeEvent(event)) out.push(value);
    return out;
  }

  safeEvent(event: TranscriptProjectedEvent): Line[] {
    try {
      return this.event(event);
    } catch {
      this.last = "step";
      const kind = typeof (event as { kind?: unknown } | null)?.kind === "string" ? oneLine((event as { kind: string }).kind, 30) : "unknown";
      return [line(`  (an event skep could not show: ${kind})`, "dim")];
    }
  }

  private gap(out: Line[]): void {
    if (this.last !== "none") out.push([]);
  }

  private stepGap(out: Line[]): void {
    if (this.last === "assistant") out.push([]);
  }

  private block(output: string, gutter: string, limit: number, style: Style = "dim", end: "head" | "tail" = "head", styleOf?: (text: string) => Style): Line[] {
    const width = this.options.width;
    const all = bodyLines(output);
    if (all.length === 0) return [];
    const room = Math.max(10, width - gutter.length);
    const styled = (text: string): Line => line(`${gutter}${text}`, styleOf ? styleOf(text) : style);
    if (this.options.expanded) {
      const out: Line[] = [];
      for (const text of all) for (const part of wrapText(text, room)) out.push(styled(part));
      return out;
    }
    const hidden = all.length - limit;
    const more = (where: string): Line => line(`${gutter}… ${hidden} ${where} line${hidden === 1 ? "" : "s"} · Ctrl-O shows all`, "dim");
    if (end === "tail") {
      const shown = all.slice(-limit).map((text) => styled(clipCells(text, room)));
      return hidden > 0 ? [more("earlier"), ...shown] : shown;
    }
    const shown = all.slice(0, limit).map((text) => styled(clipCells(text, room)));
    return hidden > 0 ? [...shown, more("more")] : shown;
  }

  event(event: TranscriptProjectedEvent): Line[] {
    const width = this.options.width;
    const out: Line[] = [];
    switch (event.kind) {
      case "message": {
        const text = typeof event.text === "string" ? event.text : "";
        if (event.role === "user") {
          if (this.last !== "none") out.push([ownSpan("─".repeat(Math.max(4, width)), "dim")]);
          out.push(line("› you", "you"), ...wrapText(text, width - 2).map((part) => line(`  ${part}`)));
          this.last = "user";
          return out;
        }
        this.gap(out);
        if (event.role === "assistant") out.push(...wrapText(text, width).map((part) => line(part)));
        else out.push(...wrapText(text, width - 2).map((part) => line(`  ${part}`, "dim")));
        this.last = "assistant";
        return out;
      }
      case "thinking":
        this.stepGap(out);
        out.push(line(event.redacted || !event.text ? "  ∴ thinking…" : `  ∴ ${oneLine(event.text, width - 4)}`, "dim"));
        this.last = "step";
        return out;
      case "tool_call": {
        this.stepGap(out);
        const tool = name(event.name, "tool");
        if (typeof event.callId === "string") this.toolNames.set(event.callId, tool);
        out.push(line(`  ▸ ${tool} ${inputSummary(event.input, width - cellWidth(tool) - 6)}`, "dim"));
        this.last = "step";
        return out;
      }
      case "tool_result": {
        const tool = name(event.name, this.toolNames.get(event.callId) ?? "tool");
        const output = typeof event.output === "string" ? event.output : "";
        const count = bodyLines(output).length;
        const images = Array.isArray(event.images) && event.images.length > 0
          ? ` · ${event.images.map((image) => `${name(String(image?.mimeType ?? "").replace("image/", ""), "image")} image, ${formatBytes(Number(image?.data))}`).join(", ")} (not shown in a terminal)`
          : "";
        if (event.isError) {
          out.push(line(`    ✗ ${tool} failed${count > 1 ? ` (${count} lines)` : ""}`, "red"), ...this.block(output, "      ", ERROR_PREVIEW_LINES, "red", "tail"));
        } else {
          out.push(line(`    ✓ ${tool}${count > 0 ? ` · ${count} line${count === 1 ? "" : "s"}` : ""}${images}`, "dim"), ...this.block(output, "      ", PREVIEW_LINES));
        }
        this.last = "step";
        return out;
      }
      case "shell": {
        this.stepGap(out);
        const command = typeof event.command === "string" ? event.command : "";
        if (event.status === "started") {
          this.shellsStarted.add(event.callId);
          out.push(line(`  $ ${oneLine(command, width - 4)}`, "dim"));
          this.last = "step";
          return out;
        }
        if (!this.shellsStarted.has(event.callId)) out.push(line(`  $ ${oneLine(command, width - 4)}`, "dim"));
        const failed = typeof event.exitCode === "number" && event.exitCode !== 0;
        const took = typeof event.durationMs === "number" ? ` · ${(event.durationMs / 1000).toFixed(1)} s` : "";
        const output = [event.stdout, event.stderr].filter((part): part is string => typeof part === "string" && part.length > 0).join("\n");
        out.push(failed ? line(`    ✗ exit ${event.exitCode}${took}`, "red") : line(`    ✓ done${took}`, "dim"));
        out.push(...this.block(output, "      ", failed ? ERROR_PREVIEW_LINES : PREVIEW_LINES, failed ? "red" : "dim", failed ? "tail" : "head"));
        this.last = "step";
        return out;
      }
      case "file_edit":
        this.stepGap(out);
        for (const file of Array.isArray(event.files) ? event.files : []) {
          const kind = typeof file.changeKind === "string" ? `${name(file.changeKind, "")} ` : "";
          const head: Line = [span(`  ✎ ${kind}${name(file.path, "a file")}`, "dim")];
          if (typeof file.addedLines === "number") head.push(span(` +${file.addedLines}`, "green"));
          if (typeof file.removedLines === "number") head.push(span(` -${file.removedLines}`, "red"));
          out.push(head);
          if (typeof file.diff === "string") out.push(...this.block(file.diff, "      ", DIFF_PREVIEW_LINES, "dim", "head", diffStyle));
        }
        this.last = "step";
        return out;
      case "web_search":
        this.stepGap(out);
        out.push(line(`  ⌕ ${oneLine(event.query ?? "", width - 4)}`, "dim"));
        this.last = "step";
        return out;
      case "interrupt":
        out.push(line("  — interrupted —", "yellow"));
        this.last = "step";
        return out;
      case "compaction":
        out.push(line("  — context compacted —", "dim"));
        this.last = "step";
        return out;
      case "turn_end":
        if (event.interrupted) out.push(line("  — turn interrupted —", "yellow"));
        return out;
      default:
        return out;
    }
  }
}

function diffStyle(text: string): Style {
  if (text.startsWith("+") && !text.startsWith("+++")) return "green";
  if (text.startsWith("-") && !text.startsWith("---")) return "red";
  return "dim";
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes)) return "size unknown";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

export function rowLines(rows: readonly Row[], width: number, expanded = false): Line[] {
  return new TranscriptRenderer({ width, expanded }).rows(rows);
}

export function eventLines(event: TranscriptProjectedEvent, width: number): Line[] {
  return new TranscriptRenderer({ width, expanded: false }).safeEvent(event);
}
