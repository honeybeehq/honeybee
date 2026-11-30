import type { AuditRow, QuestionRow } from "../../core/src/types.ts";
import type { SnapshotResult, ViewResult } from "../../daemon/src/protocol.ts";

export type Attention = "question" | "blocked" | "waiting" | "working" | "quiet";

export const ATTENTION_ORDER: readonly Attention[] = ["question", "blocked", "waiting", "working", "quiet"];

const CAPACITY_FLAG = "resource_blocked";

export interface OpenQuestion {
  id: string;
  session: string;
  text: string;
  options: string[] | null;
  asked: number;
}

export interface Change {
  kind: string;
  session: string | null;
}

export function changes(rows: readonly AuditRow[]): Change[] {
  return rows.map((row) => ({ kind: row.kind, session: row.beeId }));
}

export function openQuestions(rows: readonly QuestionRow[]): OpenQuestion[] {
  return rows.filter((row) => row.status === "open").map((row) => ({ id: row.id, session: row.beeId, text: row.text, options: row.options, asked: row.askedAt }));
}

export interface RosterEntry {
  beeId: string;
  name: string;
  handle: string | null;
  agent: string;
  attention: Attention;
  reason: string | null;
  lastOutputAt: number | null;
  question: OpenQuestion | null;
  view: ViewResult;
}

export function attentionOf(view: ViewResult, question: OpenQuestion | null): { attention: Attention; reason: string | null } {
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

export function refreshFor(rows: readonly Change[]): RosterRefresh {
  const views = new Set<string>();
  let questions = false;
  for (const row of rows) {
    if (QUESTION_KINDS.test(row.kind)) questions = true;
    if (row.session) views.add(row.session);
  }
  return { views: [...views], questions };
}

export class Roster {
  private readonly views = new Map<string, ViewResult>();
  private readonly questions = new Map<string, OpenQuestion>();

  load(snapshot: { views: SnapshotResult["views"]; questions: readonly OpenQuestion[] }): void {
    this.views.clear();
    for (const view of snapshot.views) if (view.bee && view.bee.lifecycle === "active") this.views.set(view.bee.id, view);
    this.setQuestions(snapshot.questions);
  }

  setView(beeId: string, view: ViewResult | null): void {
    if (!view || !view.bee || view.bee.lifecycle !== "active") this.views.delete(beeId);
    else this.views.set(beeId, view);
  }

  setQuestions(questions: readonly OpenQuestion[]): void {
    this.questions.clear();
    for (const question of questions) {
      const held = this.questions.get(question.session);
      if (!held || held.asked > question.asked) this.questions.set(question.session, question);
    }
  }

  view(beeId: string): ViewResult | undefined {
    return this.views.get(beeId);
  }

  question(beeId: string): OpenQuestion | null {
    return this.questions.get(beeId) ?? null;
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
