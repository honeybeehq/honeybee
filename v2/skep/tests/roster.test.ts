import assert from "node:assert/strict";
import { test } from "node:test";
import type { QuestionRow } from "../../core/src/types.ts";
import type { ViewResult } from "../../daemon/src/protocol.ts";
import { Roster, attentionOf, changes, openQuestions, refreshFor } from "../src/roster.ts";

function view(id: string, facts: Partial<ViewResult["view"]> = {}, lifecycle = "active", lastOutputAt: number | null = null): ViewResult {
  return {
    view: { beeId: id, working: false, waitingForYou: false, blocked: false, reachable: true, flags: [], lastOutputAt, lifecycle, ...facts },
    bee: { id, name: id, handle: null, agent: "claude", lifecycle },
  } as unknown as ViewResult;
}

function question(beeId: string, askedAt: number, status = "open"): QuestionRow {
  return { id: `q-${beeId}-${askedAt}`, beeId, text: "Ship it?", status, askedAt } as unknown as QuestionRow;
}

test("attention puts a question before a flag, a flag before your turn, your turn before work", () => {
  assert.equal(attentionOf(view("a", { waitingForYou: true }), openQuestions([question("a", 1)])[0]!).attention, "question");
  assert.equal(attentionOf(view("a", { blocked: true, flags: ["auth_needed"] } as never), null).reason, "auth needed");
  assert.equal(attentionOf(view("a", { waitingForYou: true }), null).attention, "waiting");
  assert.equal(attentionOf(view("a", { working: true }), null).attention, "working");
  assert.equal(attentionOf(view("a", { blocked: true, flags: ["resource_blocked"] } as never), null).attention, "quiet");
});

test("the roster ranks by attention, then newest output", () => {
  const roster = new Roster();
  roster.load({
    views: [
      view("quiet"),
      view("work", { working: true }),
      view("old-turn", { waitingForYou: true }, "active", 10),
      view("new-turn", { waitingForYou: true }, "active", 20),
      view("asked"),
      view("filed", {}, "archived"),
    ],
    questions: openQuestions([question("asked", 5), question("work", 3, "answered")]),
  });
  assert.deepEqual(roster.entries().map((entry) => entry.beeId), ["asked", "new-turn", "old-turn", "work", "quiet"]);
});

test("an archived or missing view leaves the list", () => {
  const roster = new Roster();
  roster.load({ views: [view("a"), view("b")], questions: [] });
  roster.setView("a", view("a", {}, "archived"));
  roster.setView("b", null);
  assert.equal(roster.entries().length, 0);
});

test("events name the views and questions to refresh", () => {
  const refresh = refreshFor(changes([
    { seq: 1, ts: 0, kind: "mail.enqueued", beeId: "a", payload: {} },
    { seq: 2, ts: 0, kind: "question.asked", beeId: "b", payload: {} },
    { seq: 3, ts: 0, kind: "account.put", beeId: null, payload: {} },
  ] as never));
  assert.deepEqual(refresh, { views: ["a", "b"], questions: true });
});
