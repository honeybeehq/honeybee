import { span, type Line, type Style } from "./term.ts";
import type { Composer } from "./composer.ts";

export const COMPOSER_MAX_ROWS = 6;

export function composerPrefix(composer: Composer): string {
  if (composer.isCommand) return "command › ";
  return composer.urgency === "next" ? "› " : composer.urgency === "now" ? "now › " : "queue › ";
}

export function composerLines(composer: Composer, width: number, placeholder: string): { lines: Line[]; cursor: { row: number; col: number } } {
  const prefix = composerPrefix(composer);
  const style: Style | undefined = composer.isCommand ? "cyan" : composer.urgency === "next" ? undefined : "yellow";
  const chips = composer.chips();
  composer.room = Math.max(4, width - prefix.length - 1);
  const { rows, caret } = composer.layout();
  const first = Math.max(0, Math.min(caret.row - COMPOSER_MAX_ROWS + 1, rows.length - COMPOSER_MAX_ROWS));
  const out: Line[] = rows.slice(first, first + COMPOSER_MAX_ROWS).map((row, index) => [span(index === 0 && first === 0 ? prefix : " ".repeat(prefix.length), style), ...chipSpans(row.text, chips)]);
  if (composer.empty) out[0] = [span(prefix, style), span(` ${placeholder}`, "dim")];
  return { lines: out, cursor: { row: caret.row - first, col: prefix.length + caret.col } };
}

export function chipSpans(text: string, chips: readonly string[], style: Style = "cyan"): Line {
  if (chips.length === 0) return [span(text)];
  const pattern = new RegExp(chips.map((chip) => chip.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
  const out: Line = [];
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > at) out.push(span(text.slice(at, match.index)));
    out.push(span(match[0], style));
    at = match.index + match[0].length;
  }
  if (at < text.length || out.length === 0) out.push(span(text.slice(at)));
  return out;
}
