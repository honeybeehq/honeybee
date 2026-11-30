import { dim, yellow } from "../../cli/src/style.ts";
import type { MailPendingMessage, QuestionRow } from "../../core/src/types.ts";
import { wrapText } from "./transcriptView.ts";

export const QUEUE_SHOWN = 3;

const URGENCY_WORDS: Readonly<Record<string, string>> = { now: "now", next: "next", idle: "when idle" };

function flat(text: string, max: number): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

export function queueStrip(messages: readonly MailPendingMessage[], hasMore: boolean, width: number): string[] {
  if (messages.length === 0) return [];
  const lines = [dim(`Queued for this session (${messages.length}${hasMore ? "+" : ""}) · /cancel <#> drops one before it is delivered`)];
  for (const message of messages.slice(0, QUEUE_SHOWN)) {
    const held = message.deliveryHold ? " held" : "";
    lines.push(dim(`  #${message.id} ${URGENCY_WORDS[message.urgency] ?? message.urgency}${held}  ${flat(message.body, Math.max(20, width - 24))}`));
  }
  if (messages.length > QUEUE_SHOWN) lines.push(dim(`  … ${messages.length - QUEUE_SHOWN} more`));
  return lines;
}

export function questionStrip(question: QuestionRow | null, width: number, maxLines: number): string[] {
  if (!question) return [];
  const room = Math.max(20, width - 2);
  const text = wrapText(question.text, room);
  const options = question.options?.length ? wrapText(question.options.map((option, index) => `#${index + 1} ${option.replace(/\s+/g, " ")}`).join("   "), room) : [];
  const hint = question.options?.length ? "/answer #<n> picks an option · /answer <words> answers in your own words" : "/answer <your answer>";
  const budget = Math.max(2, maxLines - options.length - 1);
  const shown = text.length > budget ? [...text.slice(0, budget - 1), "… (more: /question shows it all)"] : text;
  return [...shown.map((line, index) => yellow(`${index === 0 ? "? " : "  "}${line}`)), ...options.map((line) => yellow(`  ${line}`)), dim(`  ${hint}`)];
}

export function answerFor(question: QuestionRow | null, arg: string): { answer: string } | { error: string } {
  if (!question) return { error: "This session has no open question." };
  const text = arg.trim();
  if (text.length === 0) return { error: "Say what to answer: /answer #<n> or /answer <words>." };
  const options = question.options ?? [];
  const pick = /^#(\d+)$/.exec(text);
  if (pick) {
    const chosen = options[Number(pick[1]) - 1];
    if (chosen === undefined) return { error: options.length === 0 ? "This question has no options; answer in words." : `Choose #1 to #${options.length}.` };
    return { answer: chosen };
  }
  const exact = options.find((option) => option === text);
  if (exact !== undefined) return { answer: exact };
  if (/^\d+$/.test(text) && options.length > 0) return { error: `"${text}" is not one of the options. Use #<n> to pick option n, or answer in words.` };
  return { answer: text };
}

export function cancelTarget(messages: readonly MailPendingMessage[], arg: string): { messageId: number } | { error: string } {
  const id = Number(arg.replace(/^#/, "").trim());
  if (!Number.isSafeInteger(id) || id <= 0) return { error: "Say which: /cancel <#>." };
  if (!messages.some((message) => message.id === id)) return { error: `#${id} is not queued for this session; it may already be delivered.` };
  return { messageId: id };
}
