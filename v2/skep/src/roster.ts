import type { QuestionRow, AuditRow } from "../../core/src/types.ts";
import type { SnapshotResult, ViewResult } from "../../daemon/src/protocol.ts";

export type Attention = "question" | "blocked" | "waiting" | "working" | "quiet";

export const ATTENTION_ORDER: readonly Attention[] = ["question", "blocked", "waiting", "working", "quiet"];

const CAPACITY_FLAG = "resource_blocked";

export interface RosterEntry {
  beeId: string;
  name: string;
  handle: string | null;
  agent: string;
  attention: Attention;
  reason: string | null;
  lastOutputAt: number | null;
  question: QuestionRow | null;
  view: ViewResult;
}

export function attentionOf(view: ViewResult, question: QuestionRow | null): { attention: Attention; reason: string | null } {
  const facts = view.view;
  if (question) return { attention: "question", reason: "asked a question" };
  const flag = facts.flags.find((entry) => entry !== CAPACITY_FLAG);
  if (flag) return { attention: "blocked", reason: flag.replaceAll("_", " ") };
  if (facts.blocked && !facts.flags.includes(CAPACITY_FLAG)) return { attention: "blocked", reason: "blocked" };
  if (facts.working) return { attention: "working", reason: null };
  if (facts.waitingForYou) return { attention: "waiting", reason: "waiting for you" };
  return { attention: "quiet", reason: facts.flags.includes(CAPACITY_FLAG) ? "waiting for capacity" : null };
}

export function rank(entries: readonly RosterEntry[]): RosterEntry[] {
  return [...entries].sort((a, b) => {
    const byAttention = ATTENTION_ORDER.indexOf(a.attention) - ATTENTION_ORDER.indexOf(b.attention);
    if (byAttention !== 0) return byAttention;
    const byOutput = (b.lastOutputAt ?? 0) - (a.lastOutputAt ?? 0);
    if (byOutput !== 0) return byOutput;
    return a.name.localeCompare(b.name);
  });
}

const QUESTION_KINDS = /^question\./;

export interface RosterRefresh {
  views: string[];
  questions: boolean;
}

export function refreshFor(rows: readonly AuditRow[]): RosterRefresh {
  const views = new Set<string>();
  let questions = false;
  for (const row of rows) {
    if (QUESTION_KINDS.test(row.kind)) questions = true;
    if (row.beeId) views.add(row.beeId);
  }
  return { views: [...views], questions };
}

export class Roster {
  private readonly views = new Map<string, ViewResult>();
  private readonly openQuestions = new Map<string, QuestionRow>();

  load(snapshot: Pick<SnapshotResult, "views" | "questions">): void {
    this.views.clear();
    for (const view of snapshot.views) if (view.bee && view.bee.lifecycle === "active") this.views.set(view.bee.id, view);
    this.setQuestions(snapshot.questions);
  }

  setView(beeId: string, view: ViewResult | null): void {
    if (!view || !view.bee || view.bee.lifecycle !== "active") this.views.delete(beeId);
    else this.views.set(beeId, view);
  }

  setQuestions(questions: readonly QuestionRow[]): void {
    this.openQuestions.clear();
    for (const question of questions) {
      if (question.status !== "open") continue;
      const held = this.openQuestions.get(question.beeId);
      if (!held || held.askedAt > question.askedAt) this.openQuestions.set(question.beeId, question);
    }
  }

  view(beeId: string): ViewResult | undefined {
    return this.views.get(beeId);
  }

  question(beeId: string): QuestionRow | null {
    return this.openQuestions.get(beeId) ?? null;
  }

  allViews(): ViewResult[] {
    return [...this.views.values()];
  }

  entries(): RosterEntry[] {
    const entries: RosterEntry[] = [];
    for (const view of this.views.values()) {
      const bee = view.bee!;
      const question = this.question(bee.id);
      const { attention, reason } = attentionOf(view, question);
      entries.push({ beeId: bee.id, name: bee.name, handle: bee.handle ?? null, agent: bee.agent, attention, reason, lastOutputAt: view.view.lastOutputAt ?? null, question, view });
    }
    return rank(entries);
  }
}
