import { randomUUID } from "node:crypto";
import { statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, resolve } from "node:path";
import { withModelArg } from "../../cli/src/main.ts";
import type { KeyEvent } from "./keys.ts";
import { CLIENT_NAME } from "./name.ts";
import { line, span, type Frame, type Line } from "./term.ts";
import { cellWidth, sanitizeText } from "./text.ts";
import { wrapText } from "./transcriptView.ts";
import { fitHint } from "./sessionView.ts";

/** What a new session starts from: the session it was asked for next to, else the last one skep started. */
export interface SessionSource {
  agent: string;
  cwd: string;
  substrate: string;
  args: readonly string[] | null;
}

export interface FormDefaults {
  harnesses: string[];
  agent: string;
  model: string;
  cwd: string;
  /** The model a source session ran per harness, so cycling the harness offers the right one. */
  models: Readonly<Record<string, string>>;
}

export const FALLBACK_HARNESS = "claude";
/** The daemon's own runtime-probe stub (daemon.ts RUNTIME_PROBE_AGENT) is a configured agent, not a harness a person works with. */
const INTERNAL_HARNESSES = new Set(["runtime-probe"]);

/** The harnesses a person can start a session on: present, runnable on this computer, and not the daemon's own. */
export function offeredHarnesses(facts: ReadonlyArray<{ harness: string; present: boolean; unavailable: string | null }>): string[] {
  return facts.filter((fact) => fact.present && fact.unavailable === null && !INTERNAL_HARNESSES.has(fact.harness)).map((fact) => fact.harness);
}

/** Reads a `--model x`, `--model=x` or `-m x` out of a session's args. */
export function modelOf(args: readonly string[] | null): string {
  if (!args) return "";
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index]!;
    if ((token === "--model" || token === "-m") && index + 1 < args.length) return args[index + 1]!;
    if (token.startsWith("--model=")) return token.slice("--model=".length);
  }
  return "";
}

/**
 * The fast path: the source session's harness, model and directory (the one selected in the list, or the one
 * open), else what skep last started, else the daemon's first runnable harness in the directory skep runs in.
 * A Cell's directory is that Cell's own checkout, so a Cell source lends its harness and model but not its directory.
 */
export function formDefaults(input: { harnesses: readonly string[]; source: SessionSource | null; last: SessionSource | null; cwd: string }): FormDefaults {
  const harnesses = input.harnesses.length > 0 ? [...input.harnesses] : [FALLBACK_HARNESS];
  const models: Record<string, string> = {};
  for (const from of [input.last, input.source]) if (from && modelOf(from.args)) models[from.agent] = modelOf(from.args);
  const pick = [input.source, input.last].find((from) => from !== null && harnesses.includes(from.agent)) ?? null;
  const agent = pick?.agent ?? (harnesses.includes(FALLBACK_HARNESS) ? FALLBACK_HARNESS : harnesses[0]!);
  const place = [input.source, input.last].find((from) => from !== null && from.substrate !== "cell" && from.cwd.length > 0) ?? null;
  return { harnesses, agent, model: models[agent] ?? "", cwd: place?.cwd ?? input.cwd, models };
}

export type FieldName = "prompt" | "harness" | "model" | "cwd" | "name";
export const FIELDS: readonly FieldName[] = ["prompt", "harness", "model", "cwd", "name"];
const LABELS: Readonly<Record<FieldName, string>> = { prompt: "First message", harness: "Agent", model: "Model", cwd: "Directory", name: "Name" };

export type FormAction = { type: "submit" } | { type: "cancel" } | { type: "changed" } | { type: "ignored" };

export interface SpawnRequest {
  name: string;
  agent: string;
  cwd: string;
  substrate: "hsr";
  args?: string[];
  prompt?: string;
  parentId: null;
  idempotencyKey: string;
}

/** A name from the first words of the first message, else the directory's name. */
export function defaultName(prompt: string, cwd: string): string {
  const words = prompt.replace(/\s+/g, " ").trim();
  if (words.length > 0) {
    if (words.length <= 40) return words;
    const cut = words.slice(0, 40);
    const space = cut.lastIndexOf(" ");
    return `${space > 20 ? cut.slice(0, space) : cut}…`;
  }
  return basename(cwd) || "new session";
}

export function expandHome(path: string, home = homedir()): string {
  if (path === "~") return home;
  if (path.startsWith("~/")) return `${home}${path.slice(1)}`;
  return path;
}

export type DirectoryCheck = (path: string) => boolean;
const isDirectory: DirectoryCheck = (path) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

/**
 * The new-session form. Enter starts the session from any field; Tab/↓ and ↑ move between fields; ←/→ choose the
 * harness; Alt-Enter is a new line in the first message; Ctrl-C clears a field with text in it, else closes the
 * form, and Esc closes it. Text fields keep their own cursor. The idempotency key lives as long as the form, so
 * submitting again after an unanswered try starts the same session, never a second.
 */
export class NewSessionForm {
  readonly defaults: FormDefaults;
  harnesses: string[];
  readonly key = `${CLIENT_NAME}-spawn-${randomUUID()}`;
  focus: FieldName = "prompt";
  agent: string;
  status: string | null = null;
  busy = false;
  readonly text: Record<Exclude<FieldName, "harness">, string>;
  readonly cursor: Record<Exclude<FieldName, "harness">, number>;
  private modelEdited = false;

  constructor(defaults: FormDefaults) {
    this.defaults = defaults;
    this.agent = defaults.agent;
    this.harnesses = [...defaults.harnesses];
    this.text = { prompt: "", model: defaults.model, cwd: defaults.cwd, name: "" };
    this.cursor = { prompt: 0, model: defaults.model.length, cwd: defaults.cwd.length, name: 0 };
  }

  press(event: KeyEvent): FormAction {
    if (this.busy) return { type: "ignored" };
    const field = this.focus;
    if (event.type === "text" || event.type === "paste") {
      if (field === "harness") return event.type === "text" ? this.typeHarness(event.text) : { type: "ignored" };
      const value = field === "prompt" ? event.text : event.text.replace(/\r?\n/g, " ");
      this.insert(field, value);
      return { type: "changed" };
    }
    switch (event.name) {
      case "enter":
        return { type: "submit" };
      case "escape":
        return { type: "cancel" };
      case "ctrl-c":
        if (field !== "harness" && this.text[field].length > 0) {
          this.setText(field, "");
          return { type: "changed" };
        }
        return { type: "cancel" };
      case "tab":
      case "down":
        return this.move(1);
      case "up":
        return this.move(-1);
      case "newline":
        if (field !== "prompt") return { type: "ignored" };
        this.insert(field, "\n");
        return { type: "changed" };
      case "left":
      case "right":
        if (field === "harness") return this.cycle(event.name === "right" ? 1 : -1);
        this.cursor[field] = Math.max(0, Math.min(this.text[field].length, this.cursor[field] + (event.name === "right" ? 1 : -1)));
        return { type: "changed" };
      default:
        return field === "harness" ? { type: "ignored" } : this.edit(field, event.name);
    }
  }

  private move(step: number): FormAction {
    const index = FIELDS.indexOf(this.focus);
    this.focus = FIELDS[(index + step + FIELDS.length) % FIELDS.length]!;
    return { type: "changed" };
  }

  private cycle(step: number): FormAction {
    const list = this.harnesses;
    if (list.length < 2) return { type: "ignored" };
    const index = Math.max(0, list.indexOf(this.agent));
    this.setAgent(list[(index + step + list.length) % list.length]!);
    return { type: "changed" };
  }

  /** On the harness field a letter jumps to the next harness starting with it. */
  private typeHarness(text: string): FormAction {
    const letter = text.slice(-1).toLowerCase();
    if (letter === " ") return this.cycle(1);
    const list = this.harnesses;
    const start = list.indexOf(this.agent);
    for (let step = 1; step <= list.length; step += 1) {
      const candidate = list[(start + step) % list.length]!;
      if (candidate.toLowerCase().startsWith(letter)) {
        this.setAgent(candidate);
        return { type: "changed" };
      }
    }
    return { type: "ignored" };
  }

  /** The daemon's harness list arrived after the form opened: offer it, keeping the chosen harness when it is runnable. */
  offer(harnesses: readonly string[]): void {
    if (harnesses.length === 0) return;
    this.harnesses = [...harnesses];
    if (!harnesses.includes(this.agent)) this.setAgent(harnesses.includes(FALLBACK_HARNESS) ? FALLBACK_HARNESS : harnesses[0]!);
  }

  private setAgent(agent: string): void {
    this.agent = agent;
    if (!this.modelEdited) this.setText("model", this.defaults.models[agent] ?? "");
  }

  private setText(field: Exclude<FieldName, "harness">, value: string): void {
    this.text[field] = value;
    this.cursor[field] = value.length;
    if (field === "model") this.modelEdited = this.text.model !== (this.defaults.models[this.agent] ?? "");
  }

  private insert(field: Exclude<FieldName, "harness">, value: string): void {
    const at = this.cursor[field];
    this.text[field] = this.text[field].slice(0, at) + value + this.text[field].slice(at);
    this.cursor[field] = at + value.length;
    if (field === "model") this.modelEdited = true;
  }

  private edit(field: Exclude<FieldName, "harness">, name: string): FormAction {
    const text = this.text[field];
    const at = this.cursor[field];
    let next = text;
    let cursor = at;
    switch (name) {
      case "backspace":
        if (at === 0) return { type: "ignored" };
        next = text.slice(0, at - 1) + text.slice(at);
        cursor = at - 1;
        break;
      case "delete":
      case "ctrl-d":
        if (at >= text.length) return { type: "ignored" };
        next = text.slice(0, at) + text.slice(at + 1);
        break;
      case "home":
      case "ctrl-a":
        cursor = 0;
        break;
      case "end":
      case "ctrl-e":
        cursor = text.length;
        break;
      case "ctrl-u":
        next = text.slice(at);
        cursor = 0;
        break;
      case "ctrl-k":
        next = text.slice(0, at);
        break;
      case "ctrl-w": {
        const cut = text.slice(0, at).replace(/\S+\s*$/, "");
        next = cut + text.slice(at);
        cursor = cut.length;
        break;
      }
      default:
        return { type: "ignored" };
    }
    this.text[field] = next;
    this.cursor[field] = cursor;
    if (field === "model" && next !== text) this.modelEdited = true;
    return { type: "changed" };
  }

  /** The spawn request, or the one thing that stops it, checked before anything reaches Honeybee. */
  request(cwd = process.cwd(), exists: DirectoryCheck = isDirectory): SpawnRequest | { error: string; field: FieldName } {
    const typed = this.text.cwd.trim();
    if (typed.length === 0) return { error: "Say which directory the session works in.", field: "cwd" };
    const directory = resolve(cwd, expandHome(typed));
    if (!exists(directory)) return { error: `${directory} is not a directory on this computer.`, field: "cwd" };
    const prompt = this.text.prompt.trim().length > 0 ? this.text.prompt : null;
    const name = this.text.name.trim() || defaultName(this.text.prompt, directory);
    const model = this.text.model.trim();
    const args = model ? withModelArg(this.agent, null, model) : null;
    return {
      name,
      agent: this.agent,
      cwd: directory,
      substrate: "hsr",
      ...(args && args.length > 0 ? { args } : {}),
      ...(prompt !== null ? { prompt } : {}),
      parentId: null,
      idempotencyKey: this.key,
    };
  }
}

const PROMPT_ROWS = 6;

export function formFrame(form: NewSessionForm, banners: readonly string[], rows: number, columns: number): Frame {
  const out: Line[] = [line("New session", "title")];
  for (const banner of banners) for (const text of wrapText(banner, columns)) out.push(line(text, "yellow"));
  out.push([]);
  const labelWidth = 16;
  let cursor: { row: number; col: number } | null = null;
  const room = Math.max(8, columns - labelWidth - 3);
  for (const field of FIELDS) {
    const focused = form.focus === field;
    const label = span(`${focused ? "›" : " "} ${LABELS[field].padEnd(labelWidth - 2)}`, focused ? "cyan" : undefined);
    if (field === "harness") {
      const list = form.harnesses.map((harness) => span(harness, harness === form.agent ? (focused ? "you" : "bold") : "dim"));
      out.push([label, span(" "), ...list.flatMap((part, index) => index === 0 ? [part] : [span(" · ", "dim"), part])]);
      continue;
    }
    const value = form.text[field];
    const placeholder = field === "prompt" ? "optional · Alt-Enter new line" : field === "model" ? "the agent's default" : field === "name" ? defaultName(form.text.prompt, resolve(expandHome(form.text.cwd.trim() || "."))) : "";
    if (value.length === 0) {
      out.push([label, span(" "), span(focused && placeholder ? ` ${placeholder}` : placeholder, "dim")]);
      if (focused) cursor = { row: out.length - 1, col: labelWidth + 1 };
      continue;
    }
    const logical = value.split("\n").map(sanitizeText);
    const before = value.slice(0, form.cursor[field]).split("\n");
    const cursorLine = before.length - 1;
    const cursorCol = cellWidth(sanitizeText(before[cursorLine] ?? ""));
    const first = Math.max(0, Math.min(cursorLine - PROMPT_ROWS + 1, logical.length - PROMPT_ROWS));
    logical.slice(first, first + PROMPT_ROWS).forEach((text, index) => {
      const shift = first + index === cursorLine ? Math.max(0, cursorCol - room + 1) : 0;
      const shown = shift > 0 ? text.slice(shift) : text;
      out.push([index === 0 ? label : span(" ".repeat(labelWidth)), span(" "), span(shown)]);
      if (focused && first + index === cursorLine) cursor = { row: out.length - 1, col: labelWidth + 1 + cursorCol - shift };
    });
  }
  out.push([]);
  if (form.status) for (const text of wrapText(form.status, columns)) out.push(line(text, form.busy ? "dim" : "yellow"));
  while (out.length < rows - 1) out.push([]);
  out.length = rows - 1;
  out.push(line(form.busy ? "Starting the session…" : fitHint(["Enter start", "Tab/↑/↓ field", "←/→ agent", "Alt-Enter new line", "Esc cancel"], columns), "dim"));
  return { lines: out, cursor: form.busy ? null : cursor };
}
