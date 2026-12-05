import type { MailPendingMessage } from "../../core/src/types.ts";
import type { OpenQuestion } from "./roster.ts";
import { line, span, type Line } from "./term.ts";
import { clipCells } from "./text.ts";
import { clean, wrapText, type Asking } from "./transcriptView.ts";

export const QUEUE_SHOWN = 3;

const URGENCY_WORDS: Readonly<Record<string, string>> = { now: "interrupting", next: "", idle: "when idle" };

export function flat(text: string, max: number): string {
  return clipCells(clean(text).replace(/\s+/g, " ").trim(), Math.max(8, max));
}

export function queueStrip(messages: readonly MailPendingMessage[], hasMore: boolean, width: number): Line[] {
  if (messages.length === 0) return [];
  const out: Line[] = [];
  for (const message of messages.slice(0, QUEUE_SHOWN)) {
    const state = [URGENCY_WORDS[message.urgency] ?? "queued", message.deliveryHold ? "held" : ""].filter(Boolean).map((word) => ` · ${word}`).join("");
    const cancel = ` · /cancel ${message.id}`;
    out.push(line(`  ◦ “${flat(message.body, Math.max(20, width - state.length - cancel.length - 10))}”${state}${cancel}`, "dim"));
  }
  const more = messages.length - QUEUE_SHOWN;
  if (more > 0 || hasMore) out.push(line(`  … ${more > 0 ? `${more}${hasMore ? "+" : ""}` : "more"} queued`, "dim"));
  return out;
}

export function permissionCard(asking: Asking, width: number): Line[] {
  const room = Math.max(20, width - 4);
  const title = asking.known ? [] : clean(asking.title).split("\n").flatMap((part) => wrapText(part, room)).map((text) => line(`    ${text}`));
  return [
    [span("  ? asks permission", "warn"), ...(asking.choices ? [span(` · ${asking.choices}`)] : [])],
    ...title,
    line("    waiting for an answer · Ctrl-X Ctrl-X interrupts the turn", "dim"),
  ];
}

export function questionLines(question: OpenQuestion, width: number, pick: number | null = null): string[] {
  const room = Math.max(20, width - 4);
  return [
    ...wrapText(question.text, room),
    ...(question.options?.length ? ["", ...question.options.flatMap((option, index) => wrapText(`#${index + 1} ${option}`, room).map((text, row) => `${row === 0 && index === pick ? "› " : "  "}${text}`))] : []),
  ];
}

export function questionStrip(question: OpenQuestion | null, width: number, maxLines: number): Line[] {
  if (!question) return [];
  const room = Math.max(20, width - 2);
  const text = wrapText(question.text, room);
  const options = question.options?.length ? wrapText(question.options.map((option, index) => `#${index + 1} ${clean(option).replace(/\s+/g, " ")}`).join("   "), room) : [];
  const hint = question.options?.length ? "/answer #<n> picks an option · /answer <words> answers in your own words" : "/answer <your answer>";
  const budget = Math.max(2, maxLines - options.length - 1);
  const shown = text.length > budget ? [...text.slice(0, budget - 1), "… (more: /question shows it all)"] : text;
  return [...shown.map((text, index) => line(`${index === 0 ? "? " : "  "}${text}`, "yellow")), ...options.map((text) => line(`  ${text}`, "yellow")), line(`  ${hint}`, "dim")];
}

export function answerFor(question: OpenQuestion | null, arg: string): { answer: string } | { error: string } {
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
