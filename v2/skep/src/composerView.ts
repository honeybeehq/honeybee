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
  popup: Line[];
}

export const CARD_INSET = 2;

export function composerRows(screenRows: number): number {
  return Math.max(3, Math.min(10, Math.floor(screenRows / 3)));
}

function borderStyle(composer: Composer): Style {
  if (composer.isCommand) return "cyan";
  if (composer.urgency === "now") return "yellow";
  return "dim";
}

export function border(left: Span[], right: Span[], width: number, corners: readonly [string, string], style: Style): Line {
  const inner = Math.max(0, width - 2);
  const label = (parts: Span[]): Span[] => (parts.length === 0 ? [] : [span(" "), ...parts, span(" ")]);
  let leftParts = label(left);
  let rightParts = label(right);
  const used = (): number => lineWidth(leftParts) + lineWidth(rightParts) + (leftParts.length ? 1 : 0) + (rightParts.length ? 1 : 0);
  if (used() > inner) rightParts = [];
  if (used() > inner) {
    const room = Math.max(0, inner - 3);
    leftParts = room > 4 ? [span(" "), span(clipCells(left.map((part) => part.text).join(""), room), left[0]?.style), span(" ")] : [];
  }
  const fill = Math.max(0, inner - used());
  return [
    ownSpan(`${corners[0]}${leftParts.length ? "─" : ""}`, style),
    ...leftParts,
    span("─".repeat(fill), style),
    ...rightParts,
    ownSpan(`${rightParts.length ? "─" : ""}${corners[1]}`, style),
  ];
}

function join(parts: Array<Span | null | false | undefined>, glue = " · "): Span[] {
  const out: Span[] = [];
  for (const part of parts) {
    if (!part) continue;
    if (out.length) out.push(span(glue, "dim"));
    out.push(part);
  }
  return out;
}

function placeholder(composer: Composer, info: CardInfo): string {
  if (composer.urgency === "now") return "Write a message that interrupts the turn";
  if (composer.urgency === "idle") return "Write a message for when the session is idle";
  if (info.asked) return "Answer with /answer #<n>, or write a reply";
  if (info.working) return "Write a message; it arrives at the next safe point";
  return "Write a reply";
}

function hints(composer: Composer, info: CardInfo, rows: number, completion: Completion | null): Span[] {
  const words = (...parts: string[]): Span[] => [span(parts.join(" · "), "dim")];
  if (completion) return words(...[completion.items.length > 1 ? "↑↓ choose" : "", "Tab completes", completion.kind === "command" ? "Enter picks" : "", "Esc hides"].filter((part) => part !== ""));
  if (composer.isCommand) {
    const spec = composer.command;
    return spec ? [span(spec.summary, "dim"), span(" · Enter runs", "dim")] : words("Enter runs the command", "// sends a line that starts with /");
  }
  const recall = composer.recalling;
  if (recall) return words("↑↓ earlier, later", "Enter sends it again", "edit to change it");
  if (composer.empty) {
    if (info.ack) return [info.ack];
    return words("/ commands", "@ files", ...(composer.historySize > 0 ? ["↑ earlier"] : []), "Tab urgency", `Esc ${info.leave}`);
  }
  const paste = composer.chips().some((label) => composer.chip(label)?.kind === "paste");
  const send = composer.urgency === "now" ? "Enter interrupts and sends" : composer.urgency === "idle" ? "Enter queues it for idle" : info.working ? "Enter queues it" : "Enter send";
  if (paste) return info.wide ? words(send, "Ctrl-X Ctrl-O opens the paste", "Backspace removes a chip") : words(send, "Ctrl-X Ctrl-O opens a paste");
  if (rows > 1) return words(send, "Alt-Enter new line", "Ctrl-X Ctrl-E editor", "Ctrl-Z undo");
  if (composer.historySize >= 3) return words(send, "Tab urgency");
  return words(send, "Alt-Enter new line", "Tab urgency", "Ctrl-C clear");
}

function fitSpans(parts: Span[], room: number): Span[] {
  const text = parts.map((part) => part.text).join("");
  if (cellWidth(text) <= room) return parts;
  const style = parts[0]?.style;
  let out = "";
  for (const piece of text.split(" · ")) {
    const next = out ? `${out} · ${piece}` : piece;
    if (cellWidth(next) > room) break;
    out = next;
  }
  return out ? [span(out, style)] : room > 4 ? [span(clipCells(text, room), style)] : [];
}

export function composerCard(composer: Composer, width: number, info: CardInfo): Card {
  const style = borderStyle(composer);
  const room = Math.max(4, width - CARD_INSET * 2);
  composer.room = room;
  const chips = composer.chips();
  const { rows, caret } = composer.layout();
  const cap = composerRows(info.screenRows);
  const first = Math.max(0, Math.min(caret.row - cap + 1, rows.length - cap));
  const shown = rows.slice(first, first + cap);
  const below = rows.length - first - shown.length;
  const side = ownSpan("│", style);
  const body: Line[] = shown.map((row) => {
    const text = chipSpans(row.text, chips);
    const pad = Math.max(0, room - cellWidth(row.text));
    return [side, span(" "), ...text, span(" ".repeat(pad + 1)), side];
  });
  if (composer.empty) body[0] = [side, span("  "), span(padCells(placeholder(composer, info), room - 1), "dim"), span(" "), side];
  const spec = composer.command;
  if (spec && spec.args && /^\/\S+\s$/.test(composer.text) && composer.cursor === composer.text.length && caret.row - first < body.length) {
    const used = cellWidth(rows[caret.row]!.text);
    const ghost = clipCells(spec.args, Math.max(1, room - used));
    body[caret.row - first] = [side, span(" "), span(rows[caret.row]!.text), span(ghost, "dim"), span(" ".repeat(Math.max(0, room - used - cellWidth(ghost)) + 1)), side];
  }
  const recall = composer.recalling;
  const urgency = composer.urgency === "now" ? span("now · interrupts", "warn") : composer.urgency === "idle" ? span("when idle", "yellow") : null;
  const topLeft = join([
    info.state ?? span(info.name),
    composer.isCommand ? span("command", "cyan") : urgency,
    info.queued > 0 ? span(`${info.queued} queued`, "dim") : null,
    recall ? span(`earlier send ${recall.index} of ${recall.total}`, "dim") : null,
  ]);
  const topRight = first > 0 ? [span(`↑ ${first} more`, "dim")] : [];
  const top = border(topLeft, topRight, width, ["╭", "╮"], style);
  const completion = composer.completion();
  const ackShort = info.ack && !composer.empty && !(recall && width < 100) ? span(clipQuoted(info.ack.text, Math.max(16, Math.min(48, Math.floor(width * 0.42)))), "dim") : null;
  const bottomRight = below > 0 ? [span(`↓ ${below} more`, "dim")] : [ackShort ?? span("/help", "dim")];
  const bottomLeftRoom = Math.max(0, width - 6 - lineWidth(bottomRight) - 3);
  const bottom = border(fitSpans(hints(composer, info, rows.length, completion), bottomLeftRoom), bottomRight, width, ["╰", "╯"], style);
  const popup = completion ? completionCard(completion, width, caret.col + CARD_INSET, Math.max(3, Math.min(COMPLETION_SHOWN, Math.floor(info.screenRows / 5)))) : [];
  return { lines: [top, ...body, bottom], cursor: { row: 1 + caret.row - first, col: CARD_INSET + caret.col }, popup };
}

export function clipQuoted(text: string, room: number): string {
  if (cellWidth(text) <= room) return text;
  const quoted = /^(.*?“)(.*)(”.*)$/.exec(text);
  if (!quoted) return clipCells(text, room);
  const [, head = "", inner = "", tail = ""] = quoted;
  return `${head}${clipCells(inner, Math.max(2, room - cellWidth(head) - cellWidth(tail)))}${tail}`;
}

export function completionCard(completion: Completion, width: number, caretCol: number, limit = COMPLETION_SHOWN): Line[] {
  const count = completion.items.length;
  const shown = Math.min(limit, count);
  const start = Math.max(0, Math.min(completion.selected - shown + 1, count - shown));
  const items = completion.items.slice(start, start + shown).map((item) => {
    const cut = item.detail.indexOf(" · ");
    return { ...item, args: cut === -1 ? "" : item.detail.slice(0, cut), summary: cut === -1 ? item.detail : item.detail.slice(cut + 3) };
  });
  const labelWidth = Math.max(...items.map((item) => cellWidth(item.label)));
  const argsWidth = Math.max(0, ...items.map((item) => cellWidth(item.args)));
  const summaryWidth = Math.max(0, ...items.map((item) => cellWidth(item.summary)));
  const want = 4 + 2 + labelWidth + (argsWidth > 0 ? 2 + argsWidth : 0) + (summaryWidth > 0 ? 2 + summaryWidth : 0);
  const boxWidth = Math.min(width, Math.max(24, want));
  const inner = boxWidth - 4;
  const anchor = completion.kind === "path" ? caretCol - completion.query.length - 1 - CARD_INSET : 0;
  const left = Math.max(0, Math.min(anchor, width - boxWidth));
  const indent = ownSpan(" ".repeat(left));
  const title = completion.kind === "command" ? "commands" : "files";
  const more = count > shown ? `${completion.selected + 1} of ${count}` : "";
  const out: Line[] = [[indent, ...border([span(title, "dim")], more ? [span(more, "dim")] : [], boxWidth, ["╭", "╮"], "dim")]];
  items.forEach((item, index) => {
    const selected = start + index === completion.selected;
    let rest = Math.max(0, inner - 2 - labelWidth);
    const args = argsWidth > 0 && rest > argsWidth + 2 ? `  ${padCells(item.args, argsWidth)}` : "";
    rest -= cellWidth(args);
    const summary = item.summary && rest > 5 ? `  ${padCells(clipCells(item.summary, rest - 2), rest - 2)}` : " ".repeat(rest);
    const typed = completion.kind === "command" ? completion.query.length + 1 : item.label.lastIndexOf("/") + 1;
    const matched = item.label.toLowerCase().startsWith(completion.kind === "command" ? `/${completion.query.toLowerCase()}` : item.label.slice(0, typed).toLowerCase()) ? Math.min(typed, item.label.length) : 0;
    const label = padCells(item.label, labelWidth);
    out.push(selected
      ? [indent, ownSpan("│", "dim"), span(` › ${label}`, "pick"), span(args, "pick"), span(`${summary} `, "pick"), ownSpan("│", "dim")]
      : [
        indent,
        ownSpan("│ ", "dim"),
        span("  "),
        span(label.slice(0, matched), "bold"),
        span(label.slice(matched)),
        span(args, "dim"),
        span(summary, "dim"),
        ownSpan(" │", "dim"),
      ]);
  });
  return out;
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
