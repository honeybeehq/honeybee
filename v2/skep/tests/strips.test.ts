import assert from "node:assert/strict";
import { test } from "node:test";
import type { MailPendingMessage, QuestionRow } from "../../core/src/types.ts";
import { answerFor, cancelTarget, queueStrip, questionStrip } from "../src/strips.ts";

const question = (options: string[] | null): QuestionRow => ({ id: "q1", beeId: "b", text: "Ship it?", options, status: "open" }) as unknown as QuestionRow;
const pending = (id: number, urgency = "idle"): MailPendingMessage => ({ id, beeId: "b", body: `note ${id}`, urgency }) as unknown as MailPendingMessage;

test("an answer by number picks the offered option; words are sent as given", () => {
  assert.deepEqual(answerFor(question(["yes", "no"]), "2"), { answer: "no" });
  assert.deepEqual(answerFor(question(["yes", "no"]), "3"), { error: "Choose 1 to 2." });
  assert.deepEqual(answerFor(question(["yes", "no"]), "yes, after lunch"), { answer: "yes, after lunch" });
  assert.deepEqual(answerFor(question(null), "42"), { answer: "42" });
  assert.ok("error" in answerFor(null, "yes"));
  assert.ok("error" in answerFor(question(null), "  "));
});

test("cancel takes only a message still queued", () => {
  assert.deepEqual(cancelTarget([pending(11)], "#11"), { messageId: 11 });
  assert.ok("error" in cancelTarget([pending(11)], "12"));
  assert.ok("error" in cancelTarget([pending(11)], "x"));
});

test("strips show the question with its options and at most three queued messages", () => {
  assert.equal(questionStrip(question(["yes", "no"]), 80).length, 3);
  assert.deepEqual(questionStrip(null, 80), []);
  const lines = queueStrip([pending(1), pending(2), pending(3), pending(4)], false, 80);
  assert.equal(lines.length, 5);
  assert.match(lines[4]!, /1 more/);
  assert.deepEqual(queueStrip([], false, 80), []);
});
