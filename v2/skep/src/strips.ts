import { dim, yellow } from "../../cli/src/style.ts";
import type { MailPendingMessage, QuestionRow } from "../../core/src/types.ts";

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

export function questionStrip(question: QuestionRow | null, width: number): string[] {
  if (!question) return [];
  const lines = [yellow(`? ${flat(question.text, Math.max(20, width - 4))}`)];
  if (question.options?.length) lines.push(yellow(`  ${question.options.map((option, index) => `${index + 1}) ${option}`).join("   ")}`));
  lines.push(dim(question.options?.length ? "  /answer <number> or /answer <your own words>" : "  /answer <your answer>"));
  return lines;
}

export function answerFor(question: QuestionRow | null, arg: string): { answer: string } | { error: string } {
  if (!question) return { error: "This session has no open question." };
  const text = arg.trim();
  if (text.length === 0) return { error: "Say what to answer: /answer <number> or /answer <words>." };
  const options = question.options ?? [];
  if (/^\d+$/.test(text) && options.length > 0) {
    const chosen = options[Number(text) - 1];
    if (chosen === undefined) return { error: `Choose 1 to ${options.length}.` };
    return { answer: chosen };
  }
  return { answer: text };
}

export function cancelTarget(messages: readonly MailPendingMessage[], arg: string): { messageId: number } | { error: string } {
  const id = Number(arg.replace(/^#/, "").trim());
  if (!Number.isSafeInteger(id) || id <= 0) return { error: "Say which: /cancel <#>." };
  if (!messages.some((message) => message.id === id)) return { error: `#${id} is not queued for this session; it may already be delivered.` };
  return { messageId: id };
}
