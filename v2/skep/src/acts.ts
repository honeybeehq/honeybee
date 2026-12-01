import { randomUUID } from "node:crypto";
import type { RpcVerb } from "../../daemon/src/protocol.ts";
import type { Urgency } from "./composer.ts";
import { CLIENT_NAME } from "./name.ts";

export type Act =
  | { kind: "send"; beeId: string; body: string; urgency: Urgency }
  | { kind: "cancel"; beeId: string; messageId: number }
  | { kind: "interrupt"; beeId: string }
  | { kind: "stop"; beeId: string }
  | { kind: "revive"; beeId: string }
  | { kind: "archive"; beeId: string }
  | { kind: "answer"; beeId: string; questionId: string; answer: string };

export interface KeyedAct {
  key: string;
  act: Act;
}

export function keyed(act: Act): KeyedAct {
  return { key: `${CLIENT_NAME}-${act.kind}-${randomUUID()}`, act };
}

export function hivedCall(keyedAct: KeyedAct): { verb: RpcVerb; params: Record<string, unknown> } {
  const { key, act } = keyedAct;
  switch (act.kind) {
    case "send":
      return { verb: "send", params: { beeId: act.beeId, body: act.body, urgency: act.urgency, senderKind: "human", idempotencyKey: key } };
    case "cancel":
      return { verb: "mail.cancel", params: { beeId: act.beeId, messageId: act.messageId, idempotencyKey: key } };
    case "interrupt":
      return { verb: "bee.interrupt", params: { beeId: act.beeId, idempotencyKey: key } };
    case "stop":
    case "revive":
    case "archive":
      return { verb: act.kind, params: { beeId: act.beeId, idempotencyKey: key } };
    case "answer":
      return { verb: "question.answer", params: { questionId: act.questionId, answer: act.answer, idempotencyKey: key } };
  }
}

export function kernelAction(act: Act): { type: string; payload: Record<string, unknown> } {
  switch (act.kind) {
    case "send":
      return { type: "mail.send", payload: { beeId: act.beeId, body: act.body, urgency: act.urgency } };
    case "cancel":
      return { type: "mail.cancel", payload: { beeId: act.beeId, messageId: act.messageId } };
    case "interrupt":
    case "stop":
    case "revive":
    case "archive":
      return { type: `bees.${act.kind}`, payload: { beeId: act.beeId } };
    case "answer":
      return { type: "questions.answer", payload: { questionId: act.questionId, answer: act.answer } };
  }
}

export function actLabel(act: Act): string {
  switch (act.kind) {
    case "send":
      return act.urgency === "next" ? "message" : act.urgency === "now" ? "message (now)" : "message (queued)";
    case "cancel":
      return `cancel #${act.messageId}`;
    case "answer":
      return "answer";
    default:
      return act.kind;
  }
}

export type Lane = "apiary" | "honeybee";

export type ActOutcome =
  | { status: "done"; lane: Lane; result: unknown; deduped: boolean; resumed?: string }
  | { status: "refused"; lane: Lane; code: string; message: string }
  | { status: "unconfirmed"; lane: Lane; message: string }
  | { status: "unsent"; lane: Lane; message: string }
  | { status: "held"; lane: Lane; message: string };
