import { lineWidth, ownSpan, span, type Line, type Span, type Style } from "./term.ts";
import { cellWidth, clipCells, padCells } from "./text.ts";
import { COMPLETION_SHOWN, type Completion, type Composer } from "./composer.ts";

export interface CardInfo {
  name: string;
  state: Span | null;
  working: boolean;
  asked: boolean;
  queued: number;
  ack: Span | null;
  leave: string;
  screenRows: number;
  wide: boolean;
}

export interface Card {
  lines: Line[];
  cursor: { row: number; col: number };
}

export const CARD_INSET = 2;

export function composerRows(screenRows: number): number {
  return Math.max(3, Math.min(10, Math.floor(screenRows / 3)));
}

function rule(width: number, label: string | null): Line {
  if (!label || width < cellWidth(label) + 8) return [ownSpan("─".repeat(Math.max(4, width)))];
  return [ownSpan(`${"─".repeat(width - cellWidth(label) - 4)} `), span(label, "dim"), ownSpan(" ───")];
}

function placeholder(composer: Composer, info: CardInfo): string {
  if (composer.urgency === "now") return "Interrupt with a message";
  if (composer.urgency === "idle") return "Message for when it is idle";
  if (info.asked) return "Answer with /answer, or reply";
  return "Message";
}

function status(composer: Composer, info: CardInfo): Span[] {
  const parts: Span[] = [];
  const add = (part: Span | null): void => {
    if (!part) return;
    if (parts.length) parts.push(span(" · ", "dim"));
    parts.push(part);
  };
  const spec = composer.command;
  if (spec) {
    add(span(`/${spec.name}${spec.args ? ` ${spec.args}` : ""}`, "dim"));
    add(span(spec.summary, "dim"));
    return parts;
  }
  if (composer.isCommand) add(span("runs as a command · // sends it as a message", "dim"));
  const recall = composer.recalling;
  if (recall) add(span(`earlier send ${recall.index} of ${recall.total}`, "dim"));
  if (info.state && !info.state.text.endsWith("quiet")) add(info.state);
  if (composer.urgency === "now") add(span("now · interrupts the turn", "warn"));
  if (composer.urgency === "idle") add(span("when idle", "yellow"));
  if (info.queued > 0) add(span(`${info.queued} queued`, "dim"));
  if (info.ack && !recall) add(info.ack);
  return parts;
}

function hint(composer: Composer, rows: number, cap: number): string {
  if (composer.recalling) return "↑↓ earlier, later";
  if (composer.chips().some((label) => composer.chip(label)?.kind === "paste")) return "Ctrl-X Ctrl-O opens the paste";
  if (rows > cap) return "Ctrl-X Ctrl-E opens your editor";
  if (composer.empty && composer.historySize === 0) return "/ for commands";
  return "";
}

function footer(left: Span[], right: string, width: number): Line {
  const room = Math.max(0, width - 4);
  let shown = left;
  if (lineWidth(shown) > room) shown = [span(clipCells(shown.map((part) => part.text).join(""), room), "dim")];
  const gap = room - lineWidth(shown) - cellWidth(right);
  return gap >= 2 && right ? [ownSpan("  "), ...shown, span(" ".repeat(gap)), span(right, "dim")] : [ownSpan("  "), ...shown];
}

export function composerCard(composer: Composer, width: number, info: CardInfo): Card {
  const room = Math.max(4, width - CARD_INSET - 1);
  composer.room = room;
  const chips = composer.chips();
  const { rows, caret } = composer.layout();
  const cap = composerRows(info.screenRows);
  const first = Math.max(0, Math.min(caret.row - cap + 1, rows.length - cap));
  const shown = rows.slice(first, first + cap);
  const below = rows.length - first - shown.length;
  const prompt = composer.urgency === "now" && !composer.isCommand ? span("› ", "warn") : span("› ", "bold");
  const body: Line[] = shown.map((row, index) => [index === 0 && first === 0 ? prompt : span("  "), ...chipSpans(row.text, chips)]);
  if (composer.empty) body[0] = [prompt, span(placeholder(composer, info), "dim")];
  const spec = composer.command;
  if (spec && spec.args && /^\/\S+\s$/.test(composer.text) && composer.cursor === composer.text.length && caret.row - first < body.length) {
    const used = cellWidth(rows[caret.row]!.text);
    body[caret.row - first] = [prompt, span(rows[caret.row]!.text), span(clipCells(spec.args, Math.max(1, room - used)), "dim")];
  }
  const completion = composer.completion();
  const tail = completion
    ? completionRows(completion, width, Math.max(3, Math.min(COMPLETION_SHOWN, Math.floor(info.screenRows / 5))))
    : [footer(status(composer, info), hint(composer, rows.length, cap), width)];
  return {
    lines: [rule(width, first > 0 ? `↑ ${first} more` : null), ...body, rule(width, below > 0 ? `↓ ${below} more` : null), ...tail],
    cursor: { row: 1 + caret.row - first, col: CARD_INSET + caret.col },
  };
}

export function completionRows(completion: Completion, width: number, limit: number): Line[] {
  const count = completion.items.length;
  const shown = Math.min(limit, count);
  const start = Math.max(0, Math.min(completion.selected - shown + 1, count - shown));
  const items = completion.items.slice(start, start + shown).map((item) => {
    const cut = item.detail.indexOf(" · ");
    return { ...item, args: cut === -1 ? "" : item.detail.slice(0, cut), summary: cut === -1 ? item.detail : item.detail.slice(cut + 3) };
  });
  const labelWidth = Math.max(...items.map((item) => cellWidth(item.label)));
  const argsWidth = Math.max(0, ...items.map((item) => cellWidth(item.args)));
  const needle = (completion.kind === "command" ? `/${completion.query}` : `@${completion.query}`).toLowerCase();
  const room = Math.max(8, width - 4);
  return items.map((item, index) => {
    const selected = start + index === completion.selected;
    const label = padCells(item.label, labelWidth);
    const at = label.toLowerCase().indexOf(needle);
    const size = at === -1 ? 0 : needle.length;
    const lead = at > 0 ? label.slice(0, at) : at === 0 ? "" : label;
    const hit = at >= 0 ? label.slice(at, at + size) : "";
    const rest = at >= 0 ? label.slice(at + size) : "";
    let left = Math.max(0, room - labelWidth);
    const args = argsWidth > 0 && left > argsWidth + 2 ? `  ${padCells(item.args, argsWidth)}` : "";
    left -= cellWidth(args);
    const summary = item.summary && left > 5 ? `  ${clipCells(item.summary, left - 2)}` : "";
    return [
      span(selected ? "› " : "  ", selected ? "pick" : undefined),
      span(lead, selected ? "pick" : undefined),
      span(hit, selected ? "pick" : "bold"),
      span(rest, selected ? "pick" : undefined),
      span(args, "dim"),
      span(summary, "dim"),
    ];
  });
}

export function chipSpans(text: string, chips: readonly string[], styleOf: (label: string) => Style = () => "chip"): Line {
  if (chips.length === 0) return [span(text)];
  const pattern = new RegExp(chips.map((chip) => chip.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
  const out: Line = [];
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > at) out.push(span(text.slice(at, match.index)));
    const style = styleOf(match[0]);
    out.push(span(match[0], style));
    at = match.index + match[0].length;
  }
  if (at < text.length || out.length === 0) out.push(span(text.slice(at)));
  return out;
}
