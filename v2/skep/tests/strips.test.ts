import assert from "node:assert/strict";
import { test } from "node:test";
import type { MailPendingMessage } from "../../core/src/types.ts";
import type { OpenQuestion } from "../src/roster.ts";
import { answerFor, cancelTarget, queueStrip, questionStrip } from "../src/strips.ts";
import { lineText, type Line } from "../src/term.ts";

const question = (options: string[] | null, text = "Ship it?"): OpenQuestion => ({ id: "q1", session: "b", text, options, asked: 1 });
const pending = (id: number, urgency = "idle"): MailPendingMessage => ({ id, beeId: "b", body: `note ${id}`, urgency }) as unknown as MailPendingMessage;
const plain = (lines: Line[]): string[] => lines.map(lineText);

test("options are picked by #n, by exact label, and a bare number is never guessed", () => {
  const numeric = question(["1", "5", "10"]);
  assert.deepEqual(answerFor(numeric, "#3"), { answer: "10" });
  assert.deepEqual(answerFor(numeric, "5"), { answer: "5" });
  assert.ok("error" in answerFor(numeric, "3"));
  assert.ok("error" in answerFor(numeric, "#4"));
  assert.deepEqual(answerFor(question(["yes", "no"]), "yes, after lunch"), { answer: "yes, after lunch" });
  assert.deepEqual(answerFor(question(null), "42"), { answer: "42" });
  assert.ok("error" in answerFor(question(null), "#1"));
  assert.ok("error" in answerFor(null, "yes"));
});

test("cancel takes only a message still queued", () => {
  assert.deepEqual(cancelTarget([pending(11)], "#11"), { messageId: 11 });
  assert.ok("error" in cancelTarget([pending(11)], "12"));
  assert.ok("error" in cancelTarget([pending(11)], "x"));
});

test("the question strip shows the whole question and every option, up to its budget", () => {
  const long = Array.from({ length: 12 }, (_, i) => `sentence ${i}`).join(". ");
  const full = plain(questionStrip(question(["yes", "no"], long), 40, 20));
  assert.ok(full.join(" ").includes("sentence 11"));
  assert.ok(full.some((line) => line.includes("#1 yes") && line.includes("#2 no")));
  const capped = plain(questionStrip(question(["yes", "no"], long), 40, 4));
  assert.ok(capped.some((line) => line.includes("/question shows it all")));
  assert.deepEqual(questionStrip(null, 80, 10), []);
});

test("the queue shows at most three messages", () => {
  const lines = queueStrip([pending(1), pending(2), pending(3), pending(4)], false, 80);
  assert.equal(lines.length, 4);
  assert.match(lineText(lines[3]!), /1 queued/);
  assert.match(lineText(lines[0]!), /^◦ waiting for idle  “note 1” · \/cancel 1$/);
});
