import type { TranscriptProjectedEvent } from "../../adapters/src/transcript.ts";
import { line, ownSpan, span, type Line, type Style } from "./term.ts";
import { cellWidth, clipCells, graphemeList, sanitizeBlock, segmentWidth } from "./text.ts";
import type { Row } from "./transcript.ts";
import { quoteHeader, readCard, readableAttachments, readableLinks, shortTime, splitQuiet, type Card, type NameOf } from "./envelope.ts";
import { commandOf, humanOutput, machineKey, prettyLines } from "./toolOutput.ts";

export const PREVIEW_LINES = 3;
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

function firstLine(text: string, max: number): string {
  const lines = clean(text).trim().split("\n");
  const more = lines.length - 1;
  const head = clipCells(lines[0]!.trim(), Math.max(8, max - (more > 0 ? 14 : 0)));
  return more > 0 ? `${head} … +${more} line${more === 1 ? "" : "s"}` : head;
}

function inputSummary(input: unknown, max: number, nameOf: NameOf, verb = ""): string {
  if (input === undefined || input === null) return "";
  if (typeof input === "string") return oneLine(tidy(input), max);
  if (typeof input !== "object") return oneLine(String(input), max);
  const record = input as Record<string, unknown>;
  for (const key of ["file_path", "path", "target_file", "TargetFile", "AbsolutePath", "target_directory", "pattern", "query", "url", "description", "prompt", "toolSummary"]) {
    const value = record[key];
    if (typeof value === "string" && value.length > 0) return oneLine(tidy(value), max);
  }
  const said = verb.toLowerCase().split(/\s+/).filter((word) => word.length >= 4).map((word) => word.slice(0, 4));
  const pairs = Object.entries(record).flatMap(([key, value]) => {
    if (value === null || value === undefined || value === false || value === "" || typeof value === "object") return [];
    if (!machineKey(key, value)) return [said.includes(key.toLowerCase().slice(0, 4)) ? tidy(String(value)) : `${key}: ${tidy(String(value))}`];
    const known = typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value) ? nameOf(value) : null;
    return known ? [`${key.replace(/Id$/, "")}: ${known}`] : [];
  });
  if (pairs.length > 0) return oneLine(pairs.join(" · "), max);
  return oneLine(Object.keys(record).filter((key) => typeof record[key] === "object" && !machineKey(key, record[key])).join(", "), max);
}

function tidy(text: string): string {
  const home = process.env.HOME;
  const homed = home && home.length > 1 ? text.split(`${home}/`).join("~/") : text;
  return homed.replace(/-[0-9a-f]{12,}(?:-[0-9a-f]{12,})*(?![0-9a-zA-Z])/g, "-…").replace(/(~|(?<![\w.~])(?=\/))((?:\/[^\s/;:'"&|<>()$=]+){5,})/g, (_, root: string, rest: string) => {
    const tail = rest.split("/").slice(-2).map((part) => (part.length > 24 ? `${part.slice(0, 23)}…` : part));
    return `${root}/…/${tail.join("/")}`;
  });
}

const VERBS = new Set(["add", "answer", "archive", "ask", "attach", "cancel", "close", "comment", "copy", "create", "decide", "delete", "edit", "export", "fetch", "find", "get", "grep", "import", "list", "mark", "move", "open", "post", "read", "remove", "replace", "run", "schedule", "search", "send", "set", "spawn", "start", "stop", "submit", "update", "view", "wait", "write"]);
const NOUNS: Readonly<Record<string, string>> = { bee: "session", bees: "sessions" };

function phrase(name: string): string {
  if (!/^[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+$/.test(name)) return name;
  const words = (text: string): string[] => text.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[\s_]+/).filter(Boolean);
  const [head, ...rest] = name.split("_");
  const action = rest.length === 1 ? words(rest[0]!) : [];
  if (action.length > 1 || (action.length === 1 && VERBS.has(action[0]!))) {
    const verb = VERBS.has(action.at(-1)!) && !VERBS.has(action[0]!) ? action.at(-1)! : action[0]!;
    const object = action.filter((word, index) => !(word === verb && (index === 0 || index === action.length - 1)));
    const many = head!.toLowerCase();
    const noun = verb === "list" ? NOUNS[many] ?? many : NOUNS[many.replace(/s$/, "")] ?? many.replace(/s$/, "");
    return [verb === "send" ? "send to" : verb, ...(object.length > 0 ? object : [noun])].join(" ");
  }
  return words(name).join(" ");
}

function bodyLines(text: string): string[] {
  const all = clean(text).replace(/\n+$/, "").split("\n");
  return all.length === 1 && all[0] === "" ? [] : all;
}

function name(value: unknown, fallback: string, max = 60): string {
  return typeof value === "string" && value.trim().length > 0 ? oneLine(value, max) : fallback;
}

function shortLabel(value: unknown, command: string | null): string {
  if (typeof value !== "string") return "";
  const text = value.trim().replace(/^mcp__.+?__(?=.)/, "");
  if (text.length === 0 || text.length > 40 || text.includes("\n") || (command !== null && text === command.trim())) return "";
  return oneLine(text, 40);
}

const SHELL_TOOLS = new Set(["bash", "shell", "run_command", "run_terminal_command", "exec_command", "execute", "terminal"]);
export const MESSAGE_PREVIEW_LINES = 12;
export const NOTICE_PREVIEW_LINES = 4;
export const ASSISTANT_PREVIEW_LINES = 14;

export interface Asking {
  title: string;
  choices: string;
  known: boolean;
  lines: Line[];
  call: Line | null;
}

export interface RenderOptions {
  width: number;
  expanded: boolean;
  nameOf?: NameOf;
  now?: number;
  agent?: string;
}

const OUTPUT = "    │ ";

export class TranscriptRenderer {
  private readonly calls = new Set<string>();
  private readonly shellsStarted = new Set<string>();
  private readonly recentTitles: string[] = [];
  private last: "none" | "user" | "assistant" | "step" | "interrupt" = "none";
  private inTurn = false;
  private stepsInTurn = false;
  private readonly options: RenderOptions;
  private readonly nameOf: NameOf;
  asking: Asking | null = null;
  private lastCall: Line | null = null;
  private spoke = false;

  constructor(options: RenderOptions) {
    this.options = options;
    this.nameOf = options.nameOf ?? (() => null);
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
    if (this.speaker(out)) return;
    if (this.last === "assistant") out.push([]);
  }

  private speaker(out: Line[]): boolean {
    if (this.spoke || this.options.agent === undefined) return false;
    this.spoke = true;
    if (this.last !== "none") out.push([]);
    out.push(line(`‹ ${this.options.agent}`, "title"));
    return true;
  }

  private step(): void {
    this.last = "step";
    if (this.inTurn) this.stepsInTurn = true;
  }

  private remember(title: string): void {
    this.recentTitles.push(title.trim());
    if (this.recentTitles.length > 8) this.recentTitles.shift();
  }

  private block(output: string, gutter: string, limit: number, style: Style = "dim", end: "head" | "tail" = "head", styleOf?: (text: string) => Style, wrap = false): Line[] {
    const width = this.options.width;
    const room = Math.max(10, width - gutter.length);
    const all = wrap ? bodyLines(output).flatMap((text) => wrapText(text, room)) : bodyLines(output);
    if (all.length === 0) return [];
    const framed = (text: string, look: Style): Line => (gutter.trim() ? [ownSpan(gutter, "dim"), span(text, look)] : line(`${gutter}${text}`, look));
    const styled = (text: string): Line => framed(text, styleOf ? styleOf(text) : style);
    if (this.options.expanded) {
      const out: Line[] = [];
      for (const text of all) for (const part of wrap ? [text] : wrapText(text, room)) out.push(styled(part));
      return out;
    }
    const hidden = all.length - limit;
    const more = (where: string): Line => framed(`… ${hidden} ${where} line${hidden === 1 ? "" : "s"}`, "dim");
    if (end === "tail") {
      const shown = all.slice(-limit).map((text) => styled(clipCells(text, room)));
      return hidden > 0 ? [more("earlier"), ...shown] : shown;
    }
    const shown = all.slice(0, limit).map((text) => styled(clipCells(text, room)));
    return hidden > 0 ? [...shown, more("more")] : shown;
  }

  private folded(label: string, text: string, gutter: string): Line[] {
    const count = bodyLines(text).length;
    if (!this.options.expanded) return [line(`${gutter}◇ ${label}${count > 0 ? ` · ${count} line${count === 1 ? "" : "s"}` : ""}`, "dim")];
    return [line(`${gutter}◇ ${label}`, "dim"), ...this.block(text, `${gutter}  `, Infinity, "dim", "head", undefined, true)];
  }

  private turnRule(out: Line[]): boolean {
    const midTurn = this.inTurn && this.stepsInTurn;
    if (!midTurn && this.last !== "none") out.push([ownSpan("─".repeat(Math.max(4, this.options.width)), "dim")]);
    else if (midTurn) this.gap(out);
    return midTurn;
  }

  private textBody(text: string, limit: number, style?: Style): Line[] {
    const width = this.options.width;
    const room = Math.max(10, width - 2);
    const out: Line[] = [];
    let quoting = false;
    for (const raw of clean(this.links(text)).split("\n")) {
      const quoted = quoteHeader(raw);
      if (quoted !== null) {
        if (this.options.expanded) out.push(...this.full("  ↳ ", raw));
        else out.push(line(`  ↳ ${oneLine(quoted, room - 2)}`, "dim"));
        quoting = true;
        continue;
      }
      if (quoting && /^>/.test(raw)) {
        for (const part of wrapText(raw.replace(/^> ?/, ""), room - 2)) out.push(line(`  │ ${part}`, "dim"));
        continue;
      }
      quoting = false;
      if (raw.length === 0) out.push([]);
      else for (const part of wrapText(raw, room)) out.push(line(`  ${part}`, style));
    }
    while (out.length > 0 && out.at(-1)!.length === 0) out.pop();
    if (this.options.expanded || out.length <= limit) return out;
    const hidden = out.length - limit;
    return [...out.slice(0, limit), line(`  … ${hidden} more line${hidden === 1 ? "" : "s"}`, "dim")];
  }

  private links(text: string): string {
    return this.options.expanded ? text : readableAttachments(readableLinks(text, this.nameOf));
  }

  private meta(meta: Record<string, unknown>): Line[] {
    if (!this.options.expanded) return [];
    const parts = Object.entries(meta).filter(([key]) => key !== "version").map(([key, value]) => `${key} ${typeof value === "string" ? value : JSON.stringify(value)}`);
    return parts.length > 0 ? this.block(parts.join(" · "), "  ", Infinity, "dim", "head", undefined, true) : [];
  }

  private userMessage(text: string, compactSummary: boolean): Line[] {
    const out: Line[] = [];
    const card = readCard("user", text, this.nameOf, compactSummary);
    if (card.kind === "interrupted") {
      if (this.last !== "interrupt") out.push(line("  — interrupted —", "yellow"));
      this.last = "interrupt";
      return out;
    }
    if (card.kind === "context") {
      this.gap(out);
      out.push(...this.folded(card.label, card.text, ""));
      this.last = "step";
      return out;
    }
    const midTurn = this.turnRule(out);
    if (card.kind === "hive") {
      this.spoke = false;
      out.push(...this.hiveCard(card, midTurn));
      this.last = "user";
      return out;
    }
    this.spoke = false;
    if (card.text.length > 0 || card.folds.length === 0) {
      out.push(midTurn ? [span("› you", "you"), span(" · while working", "dim")] : line("› you", "you"));
      out.push(...this.textBody(card.text, MESSAGE_PREVIEW_LINES));
    }
    for (const fold of card.folds) out.push(...this.folded(fold.label, fold.text, card.text.length > 0 ? "  " : ""));
    this.last = "user";
    return out;
  }

  private hiveCard(card: Extract<Card, { kind: "hive" }>, midTurn: boolean): Line[] {
    const loud = card.label === "message" || card.label === "answer";
    const tail = [card.label, card.urgent ? "urgent" : "", midTurn ? "while working" : "", shortTime(card.at, this.options.now)].filter(Boolean).join(" · ");
    const head: Line = loud ? [span(`◆ ${card.sender}`, "cyan"), span(` · ${tail}`, "dim")] : [span(`◇ ${card.sender} · ${tail}`, "dim")];
    return [head, ...this.textBody(this.options.expanded ? card.raw : card.body, loud ? MESSAGE_PREVIEW_LINES : NOTICE_PREVIEW_LINES, loud ? undefined : "dim"), ...this.meta(card.meta)];
  }

  private commandLines(command: string): Line[] {
    return this.options.expanded ? this.full("  $ ", command) : [line(`  $ ${firstLine(tidy(command), this.options.width - 4)}`, "dim")];
  }

  private full(prefix: string, text: string, style: Style = "dim"): Line[] {
    const room = Math.max(10, this.options.width - cellWidth(prefix));
    const indent = " ".repeat(cellWidth(prefix));
    const parts = bodyLines(text).flatMap((part) => wrapText(part, room));
    return parts.map((part, index) => line(`${index === 0 ? prefix : indent}${part}`, style));
  }

  private permission(text: string, call: Line | null): Line[] | null {
    const asked = /^Permission requested: ([\s\S]*?)(?: \[([^[\]]*)\])?$/.exec(text);
    if (asked) {
      const title = asked[1]!;
      const choices = (asked[2] ?? "").split(", ").map((choice) => choice.replace(/ \([^)]*\)$/, "")).filter(Boolean).join(" / ");
      const known = this.recentTitles.includes(title.trim());
      const room = this.options.width - 24 - cellWidth(choices);
      const out: Line[] = [line(`  ? asks permission${known ? "" : `: ${firstLine(title, room)}`}${choices ? ` · ${choices}` : ""}`, "dim")];
      if (!known && this.options.expanded) out.push(...this.block(title, "      ", Infinity, "dim", "head", undefined, true));
      this.asking = { title, choices, known, lines: out, call: known ? call : null };
      return out;
    }
    const answered = /^Permission (allowed|denied|cancelled|answered [^:\n]+): [\s\S]*$/.exec(text);
    if (!answered) return null;
    const verdict = answered[1]!;
    return [verdict === "denied" ? line("    ✗ denied", "red") : line(`    ${verdict === "allowed" ? "✓" : "–"} ${verdict}`, "dim")];
  }

  event(event: TranscriptProjectedEvent): Line[] {
    const width = this.options.width;
    const out: Line[] = [];
    const call = this.lastCall;
    if (event.kind !== "token_usage" && event.kind !== "turn_start") {
      this.asking = null;
      this.lastCall = null;
    }
    switch (event.kind) {
      case "turn_start":
        if (!(this.inTurn && this.stepsInTurn)) this.stepsInTurn = false;
        this.inTurn = true;
        return out;
      case "message": {
        const text = typeof event.text === "string" ? event.text : "";
        if (event.role === "user") return this.userMessage(text, event.isCompactSummary === true);
        if (event.role === "assistant") {
          const { text: said, quiet } = splitQuiet(text);
          if (said.trim().length > 0) {
            if (!this.speaker(out)) this.gap(out);
            const failed = /^API Error:/.test(said.trim());
            const indent = this.options.agent === undefined ? "" : "  ";
            const saidLines = wrapText(clean(this.links(said)).replace(/\n+$/, ""), width - indent.length).map((part) => line(part ? `${indent}${part}` : "", failed ? "red" : undefined));
            const hidden = saidLines.length - ASSISTANT_PREVIEW_LINES;
            if (this.options.expanded || hidden <= 0) out.push(...saidLines);
            else out.push(...saidLines.slice(0, ASSISTANT_PREVIEW_LINES), line(`${indent}… ${hidden} more line${hidden === 1 ? "" : "s"}`, "dim"));
            this.last = "assistant";
          }
          if (quiet) out.push(line("  · quiet", "dim"));
          if (this.inTurn) this.stepsInTurn = true;
          return out;
        }
        const permission = this.permission(text.trim(), call);
        if (permission) {
          out.push(...permission);
          this.step();
          return out;
        }
        this.stepGap(out);
        const card = readCard(event.role, text, this.nameOf);
        if (card.kind === "context") out.push(...this.folded(card.label, card.text, "  "));
        else if (card.kind === "hive") out.push(...this.hiveCard(card, false).map((value, index) => (index === 0 ? [span("  "), ...value] : value)));
        else if (card.kind === "interrupted") out.push(line("  — interrupted —", "yellow"));
        else {
          if (card.text.length > 0) out.push(...this.block(this.links(card.text), "  ", NOTICE_PREVIEW_LINES, "dim", "head", undefined, true));
          for (const fold of card.folds) out.push(...this.folded(fold.label, fold.text, "  "));
        }
        this.step();
        return out;
      }
      case "thinking":
        if ((event.redacted || !event.text) && !this.options.expanded) return out;
        this.stepGap(out);
        if (this.options.expanded && !event.redacted && event.text) out.push(...this.full("  ∴ ", event.text));
        else out.push(line(event.redacted || !event.text ? "  ∴ thinking…" : `  ∴ ${oneLine(event.text, width - 4)}`, "dim"));
        this.step();
        return out;
      case "tool_call": {
        this.stepGap(out);
        const command = commandOf(event.input);
        const label = shortLabel(event.name, command);
        if (typeof event.callId === "string") this.calls.add(event.callId);
        if (typeof event.name === "string") this.remember(event.name);
        if (command !== null) {
          this.remember(command);
          const tool = label && !SHELL_TOOLS.has(label.toLowerCase()) ? `${label} ` : "";
          if (this.options.expanded) out.push(...this.full(`  $ ${tool}`, command));
          else {
            const [, program = "", rest = ""] = /^(\S*)([\s\S]*)$/.exec(firstLine(tidy(command), width - 4 - cellWidth(tool)))!;
            out.push([span("  $ ", "dim"), span(`${tool}${program}`), span(rest, "dim")]);
          }
          const options = Object.fromEntries(Object.entries(event.input as Record<string, unknown>).filter(([key]) => !["command", "CommandLine", "cmd"].includes(key)));
          if (this.options.expanded && Object.keys(options).length > 0) out.push(...this.block(prettyLines(options).join("\n"), "      ", Infinity, "dim", "head", undefined, true));
        } else {
          const tool = label ? phrase(label) : name(event.name, "tool", width - 4);
          const args = inputSummary(event.input, width - cellWidth(tool) - 6, this.nameOf, tool);
          out.push([span("  ▸ ", "dim"), span(tool), ...(args ? [span(` ${args}`, "dim")] : [])]);
          if (this.options.expanded && event.input !== null && event.input !== undefined) out.push(...this.block(typeof event.input === "object" ? prettyLines(event.input).join("\n") : String(event.input), "      ", Infinity, "dim", "head", undefined, true));
        }
        this.lastCall = this.options.expanded ? null : out[out.length - 1] ?? null;
        this.step();
        return out;
      }
      case "tool_result": {
        const tool = this.calls.has(event.callId) ? "" : phrase(shortLabel(event.name, null));
        const human = humanOutput(typeof event.output === "string" ? event.output : "", this.nameOf);
        const output = human.text;
        const count = bodyLines(output).length;
        const images = Array.isArray(event.images) && event.images.length > 0
          ? ` · ${event.images.map((image) => `${name(String(image?.mimeType ?? "").replace("image/", ""), "image")} image, ${formatBytes(Number(image?.data))}`).join(", ")} (not shown in a terminal)`
          : "";
        const exit = human.exitCode;
        const failed = event.isError || human.failed === true || (exit !== null && exit !== 0);
        const lines = [count > 0 ? `${count} line${count === 1 ? "" : "s"}` : "", ...(human.notes ?? [])].filter(Boolean).join(" · ");
        const details = this.options.expanded && human.details ? [line("      ┄ reported with the output", "dim"), ...this.block(human.details, "        ", Infinity, "dim", "head", undefined, true)] : [];
        if (failed) {
          const status = exit !== null && exit !== 0 ? `exit ${exit}` : "failed";
          out.push(line(`    ✗ ${[tool ? `${tool} ${status}` : status, lines].filter(Boolean).join(" · ")}`, "red"), ...this.block(output, OUTPUT, ERROR_PREVIEW_LINES, "red", "tail"), ...details);
        } else {
          const summary = human.summary !== undefined && human.summary.length > 0 && !this.options.expanded ? tidy(human.summary) : "";
          const said = [tool, ...(human.notes ?? []), summary || (count > 0 ? `${count} line${count === 1 ? "" : "s"}` : "")].filter(Boolean).join(" · ") || (exit === 0 ? "exit 0" : "done");
          out.push([span("    ✓ ", "dim"), span(oneLine(said, width - 6 - cellWidth(images)), "dim"), ...(images ? [span(images, "dim")] : [])]);
          if (!summary) out.push(...this.block(output, OUTPUT, PREVIEW_LINES), ...details);
        }
        this.step();
        return out;
      }
      case "shell": {
        this.stepGap(out);
        const command = typeof event.command === "string" ? event.command : "";
        if (event.status === "started") {
          this.shellsStarted.add(event.callId);
          out.push(...this.commandLines(command));
          this.step();
          return out;
        }
        if (!this.shellsStarted.has(event.callId)) out.push(...this.commandLines(command));
        const failed = typeof event.exitCode === "number" && event.exitCode !== 0;
        const took = typeof event.durationMs === "number" ? ` · ${(event.durationMs / 1000).toFixed(1)} s` : "";
        const output = humanOutput([event.stdout, event.stderr].filter((part): part is string => typeof part === "string" && part.length > 0).join("\n")).text;
        out.push(failed ? line(`    ✗ exit ${event.exitCode}${took}`, "red") : line(`    ✓ done${took}`, "dim"));
        out.push(...this.block(output, OUTPUT, failed ? ERROR_PREVIEW_LINES : PREVIEW_LINES, failed ? "red" : "dim", failed ? "tail" : "head"));
        this.step();
        return out;
      }
      case "file_edit":
        this.stepGap(out);
        for (const file of Array.isArray(event.files) ? event.files : []) {
          const kind = typeof file.changeKind === "string" ? `${name(file.changeKind, "")} ` : "";
          const path = this.options.expanded && typeof file.path === "string" && file.path.length > 0 ? clean(file.path).replace(/\s+/g, " ") : name(file.path, "a file");
          const head: Line = [span(`  ✎ ${kind}${path}`, "dim")];
          if (typeof file.addedLines === "number") head.push(span(` +${file.addedLines}`, "green"));
          if (typeof file.removedLines === "number") head.push(span(` -${file.removedLines}`, "red"));
          out.push(head);
          if (typeof file.diff === "string") out.push(...this.block(file.diff, OUTPUT, DIFF_PREVIEW_LINES, "dim", "head", diffStyle));
        }
        this.step();
        return out;
      case "web_search":
        this.stepGap(out);
        if (this.options.expanded) out.push(...this.full("  ⌕ ", event.query ?? ""));
        else out.push(line(`  ⌕ ${oneLine(event.query ?? "", width - 4)}`, "dim"));
        this.step();
        return out;
      case "interrupt":
        this.inTurn = false;
        this.stepsInTurn = false;
        if (this.last !== "interrupt") out.push(line("  — interrupted —", "yellow"));
        this.last = "interrupt";
        return out;
      case "compaction":
        out.push(line("  — context compacted —", "dim"));
        this.step();
        return out;
      case "turn_end":
        this.inTurn = false;
        this.stepsInTurn = false;
        if (event.interrupted && this.last !== "interrupt") {
          out.push(line("  — turn interrupted —", "yellow"));
          this.last = "interrupt";
        }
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

export function rowLines(rows: readonly Row[], width: number, expanded = false, nameOf?: NameOf): Line[] {
  return new TranscriptRenderer({ width, expanded, ...(nameOf ? { nameOf } : {}) }).rows(rows);
}

export function eventLines(event: TranscriptProjectedEvent, width: number): Line[] {
  return new TranscriptRenderer({ width, expanded: false }).safeEvent(event);
}
