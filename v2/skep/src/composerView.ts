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
  if (recall) return info.wide ? words("↑↓ earlier, later", "Enter sends it again", "edit to change it") : words("↑↓ earlier, later", "Enter resends");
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
  const completion = composer.completion();
  const topLeft = join([
    info.state ?? span(info.name),
    completion ? span(completion.kind === "command" ? `commands${completion.items.length > 1 ? ` · ${completion.selected + 1} of ${completion.items.length}` : ""}` : `files · ${completion.selected + 1} of ${completion.items.length}`, "cyan") : composer.isCommand ? span("command", "cyan") : urgency,
    info.queued > 0 ? span(`${info.queued} queued`, "dim") : null,
    recall ? span(`earlier send ${recall.index} of ${recall.total}`, "dim") : null,
  ]);
  const topRight = first > 0 ? [span(`↑ ${first} more`, "dim")] : [];
  const top = border(topLeft, topRight, width, ["╭", "╮"], style);
  const ackShort = info.ack && !composer.empty ? span(clipQuoted(info.ack.text, Math.max(16, Math.min(48, Math.floor(width * 0.42)))), "dim") : null;
  const bottomRight = below > 0 ? [span(`↓ ${below} more`, "dim")] : [ackShort ?? span("/help", "dim")];
  const bottomLeftRoom = Math.max(0, width - 6 - lineWidth(bottomRight) - 3);
  const bottom = border(fitSpans(hints(composer, info, rows.length, completion), bottomLeftRoom), bottomRight, width, ["╰", "╯"], style);
  const list = completion ? completionRows(completion, width, Math.max(3, Math.min(COMPLETION_SHOWN, Math.floor(info.screenRows / 5))), style) : [];
  return { lines: [top, ...list, ...body, bottom], cursor: { row: 1 + list.length + caret.row - first, col: CARD_INSET + caret.col } };
}

export function clipQuoted(text: string, room: number): string {
  if (cellWidth(text) <= room) return text;
  const quoted = /^(.*?“)(.*)(”.*)$/.exec(text);
  if (!quoted) return clipCells(text, room);
  const [, head = "", inner = "", tail = ""] = quoted;
  return `${head}${clipCells(inner, Math.max(2, room - cellWidth(head) - cellWidth(tail)))}${tail}`;
}

export function completionRows(completion: Completion, width: number, limit: number, style: Style): Line[] {
  const count = completion.items.length;
  const shown = Math.min(limit, count);
  const start = Math.max(0, Math.min(completion.selected - shown + 1, count - shown));
  const room = Math.max(4, width - 4);
  const items = completion.items.slice(start, start + shown).map((item) => {
    const cut = item.detail.indexOf(" · ");
    return { ...item, args: cut === -1 ? "" : item.detail.slice(0, cut), summary: cut === -1 ? item.detail : item.detail.slice(cut + 3) };
  });
  const labelWidth = Math.max(...items.map((item) => cellWidth(item.label)));
  const argsWidth = Math.max(0, ...items.map((item) => cellWidth(item.args)));
  const side = ownSpan("│", style);
  const needle = (completion.kind === "command" ? `/${completion.query}` : `@${completion.query}`).toLowerCase();
  const rows: Line[] = items.map((item, index) => {
    const selected = start + index === completion.selected;
    const label = padCells(item.label, labelWidth);
    let at = label.toLowerCase().indexOf(needle);
    let size = needle.length;
    if (at === -1 && completion.query.length > 1) {
      const tail = completion.query.slice(completion.query.lastIndexOf("/") + 1).toLowerCase();
      at = tail ? label.toLowerCase().indexOf(tail, label.lastIndexOf("/") + 1) : -1;
      size = tail.length;
    }
    const lead = at > 0 ? label.slice(0, at) : at === 0 ? "" : label;
    const hit = at >= 0 ? label.slice(at, at + size) : "";
    const rest = at >= 0 ? label.slice(at + size) : "";
    let left = Math.max(0, room - 2 - labelWidth);
    const args = argsWidth > 0 && left > argsWidth + 2 ? `  ${padCells(item.args, argsWidth)}` : "";
    left -= cellWidth(args);
    const summary = item.summary && left > 5 ? `  ${padCells(clipCells(item.summary, left - 2), left - 2)}` : " ".repeat(left);
    return [
      side,
      span(selected ? " › " : "   ", selected ? "pick" : undefined),
      span(lead, selected ? "pick" : undefined),
      span(hit, selected ? "pick" : "bold"),
      span(rest, selected ? "pick" : undefined),
      span(args, selected ? "pick" : "dim"),
      span(`${summary} `, selected ? "pick" : "dim"),
      side,
    ];
  });
  return [...rows, border([], [], width, ["├", "┤"], style)];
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
