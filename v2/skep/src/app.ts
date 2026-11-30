import { resolveBeeIn } from "../../cli/src/main.ts";
import type { AuditRow, MailPendingMessage, MailPendingResult, QuestionRow } from "../../core/src/types.ts";
import { RpcError, type ListResult, type ViewResult } from "../../daemon/src/protocol.ts";
import { actLabel, keyed, type Act, type ActOutcome, type KeyedAct } from "./acts.ts";
import { Composer, URGENCY_COMMANDS, composerLines, type ComposerAction } from "./composer.ts";
import { editInEditor } from "./editor.ts";
import { KeyParser, type KeyEvent } from "./keys.ts";
import { HivedLink, stateLine, type LinkState } from "./link.ts";
import { Sender, type KernelExecution } from "./sender.ts";
import { listFrame } from "./listView.ts";
import { Roster, refreshFor } from "./roster.ts";
import { fitHint, sessionFrame, stateWord } from "./sessionView.ts";
import type { Screen } from "./term.ts";
import { TranscriptFeed, type Row } from "./transcript.ts";
import { TranscriptRenderer, wrapText } from "./transcriptView.ts";
import { answerFor, cancelTarget, queueStrip, questionStrip } from "./strips.ts";

const VIEW_COALESCE_MS = 50;
export const REEXEC_EXIT = 75;
export const CRASH_EXIT = 70;
export const APIARY_DOWN = "Apiary is not running. Messages go straight to Honeybee; Inbox, proofs and landing are unavailable.";
const RESOLVE_LIMIT = 64;
export const ACT_LINES = 4;
export const LEAVE_AGAIN_MS = 3000;
export const CONFIRM_MS = 10_000;
const CONFIRMED_COMMANDS = new Set(["stop", "archive"]);

export type ActState = "sending" | "done" | "refused" | "unsent" | "unconfirmed";

export interface ActRecord {
  item: KeyedAct;
  state: ActState;
  line: string;
}

export class SessionState {
  rows: Row[] = [];
  lines: string[] = [];
  width = 0;
  scroll = 0;
  note: string | null = null;
  opened = false;
  logPath: string | null = null;
  feed: TranscriptFeed | null = null;
  readonly composer = new Composer();
  status: string | null = null;
  acts: ActRecord[] = [];
  chain: Promise<void> = Promise.resolve();
  pending: MailPendingMessage[] = [];
  pendingMore = false;
  shownQuestionId: string | null = null;
  confirm: { name: string; until: number } | null = null;
  leaveWarnedAt = -Infinity;
  readonly beeId: string;
  readonly fromList: boolean;
  expanded = false;
  private renderer = new TranscriptRenderer({ width: 80, expanded: false });

  constructor(beeId: string, fromList: boolean) {
    this.beeId = beeId;
    this.fromList = fromList;
  }

  layout(width: number): void {
    if (width === this.width) return;
    this.width = width;
    this.rebuild();
  }

  toggleExpanded(): void {
    this.expanded = !this.expanded;
    this.scroll = 0;
    this.rebuild();
  }

  private rebuild(): void {
    this.renderer = new TranscriptRenderer({ width: this.width, expanded: this.expanded });
    this.lines = this.renderer.rows(this.rows);
  }

  add(rows: Row[], placement: "append" | "prepend" | "reset"): void {
    if (placement === "reset") {
      this.rows = rows;
      this.scroll = 0;
      this.rebuild();
      return;
    }
    if (placement === "prepend") {
      this.rows = [...rows, ...this.rows];
      this.rebuild();
      return;
    }
    this.rows.push(...rows);
    const added = this.renderer.rows(rows);
    this.lines.push(...added);
    if (this.scroll > 0) this.scroll += added.length;
  }

  get unsettled(): ActRecord[] {
    return this.acts.filter((record) => record.state === "sending" || record.state === "unconfirmed");
  }

  get retryable(): ActRecord | undefined {
    return this.acts.find((record) => record.state === "unconfirmed");
  }
}

export interface AppDeps {
  screen: Screen;
  link: (app: App) => HivedLink;
  transcriptRoot: string;
  kernel?: KernelExecution | null;
  onMismatch?: () => boolean;
}

export class App {
  private readonly roster = new Roster();
  private readonly keys = new KeyParser();
  private selectedId: string | null = null;
  private selectedIndex = 0;
  private linkState: LinkState = { kind: "connecting" };
  private lastLiveAt: number | null = null;
  private dirtyViews = new Set<string>();
  private questionsDirty = false;
  private refreshTimer: NodeJS.Timeout | null = null;
  private drawTimer: NodeJS.Timeout | null = null;
  private note: string | null = null;
  private session: SessionState | null = null;
  private pendingSession: string | null = null;
  private finished = false;
  private done: (code: number) => void = () => undefined;
  readonly link: HivedLink;
  private readonly screen: Screen;
  private readonly transcriptRoot: string;
  private readonly sender: Sender;
  private readonly kernel: KernelExecution | null;
  private readonly onMismatch: () => boolean;

  constructor(deps: AppDeps) {
    this.onMismatch = deps.onMismatch ?? (() => false);
    this.screen = deps.screen;
    this.transcriptRoot = deps.transcriptRoot;
    this.link = deps.link(this);
    this.kernel = deps.kernel ?? null;
    this.sender = new Sender(this.link, this.kernel);
  }

  run(session?: string): Promise<number> {
    this.pendingSession = session ?? null;
    return new Promise((resolve) => {
      this.done = (code) => {
        if (this.finished) return;
        this.finished = true;
        this.session?.feed?.close();
        this.link.stop();
        this.screen.leave();
        resolve(code);
      };
      this.screen.enter();
      this.screen.onResize(() => this.draw());
      this.screen.onInput((chunk) => this.guard(() => this.onInput(chunk)));
      setInterval(() => this.draw(), 5000).unref();
      this.link.start();
      this.draw();
    });
  }

  draft(): string {
    return this.session?.composer.text ?? "";
  }

  unsettledReport(): string[] {
    return (this.session?.unsettled ?? []).map((record) => `${actLabel(record.item.act)} (key ${record.item.key}) was not confirmed${record.item.act.kind === "send" ? `: ${record.item.act.body}` : ""}`);
  }

  crash(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    const draft = this.draft();
    const unsettled = this.unsettledReport();
    this.done(CRASH_EXIT);
    process.stderr.write(`skep stopped because of an error: ${message}\n`);
    if (draft.length > 0) process.stderr.write(`Your unsent text was:\n${draft}\n`);
    for (const line of unsettled) process.stderr.write(`${line}\n`);
  }

  private guard(fn: () => void): void {
    try {
      fn();
    } catch (error) {
      this.crash(error);
    }
  }

  onState(state: LinkState): void {
    if (state.kind === "mismatch" && this.onMismatch()) return this.done(REEXEC_EXIT);
    this.linkState = state;
    if (state.kind === "live") {
      this.lastLiveAt = Date.now();
      if (this.session) void this.refreshPending(this.session);
    }
    this.draw();
  }

  onSnapshot(views: ViewResult[], questions: QuestionRow[]): void {
    this.roster.load({ views, questions });
    this.lastLiveAt = Date.now();
    if (this.pendingSession !== null) void this.openNamed(this.pendingSession);
    else if (this.session && !this.session.opened) void this.openFeed(this.session);
    this.draw();
  }

  onEvents(rows: AuditRow[]): void {
    const refresh = refreshFor(rows);
    for (const beeId of refresh.views) this.dirtyViews.add(beeId);
    if (refresh.questions) this.questionsDirty = true;
    this.lastLiveAt = Date.now();
    this.refreshTimer ??= setTimeout(() => {
      this.refreshTimer = null;
      void this.refresh();
    }, VIEW_COALESCE_MS);
  }

  private async refresh(): Promise<void> {
    const beeIds = [...this.dirtyViews];
    const questions = this.questionsDirty;
    this.dirtyViews.clear();
    this.questionsDirty = false;
    await Promise.all(beeIds.map(async (beeId) => {
      try {
        this.roster.setView(beeId, await this.link.request<ViewResult>("view", { beeId }));
      } catch (error) {
        if (error instanceof RpcError && error.code === "bee_not_found") this.roster.setView(beeId, null);
      }
    }));
    if (questions) {
      try {
        this.roster.setQuestions((await this.link.request<{ questions: QuestionRow[] }>("question.list", { open: true })).questions);
      } catch {
        this.questionsDirty = true;
      }
    }
    const session = this.session;
    if (session && beeIds.includes(session.beeId)) {
      void this.refreshPending(session);
      const path = this.roster.view(session.beeId)?.bee?.sessionLogPath ?? null;
      if (session.opened && path !== session.logPath) void this.openFeed(session);
    }
    this.draw();
  }

  banners(): string[] {
    const banners: string[] = [];
    if (!this.kernel?.answering) banners.push(APIARY_DOWN);
    const line = stateLine(this.linkState);
    if (line === null) return banners;
    const when = this.lastLiveAt === null ? "" : ` Showing what it said at ${new Date(this.lastLiveAt).toLocaleTimeString()}.`;
    return [...banners, `${line}${when}`];
  }

  private async openNamed(needle: string): Promise<void> {
    this.pendingSession = null;
    try {
      const { views, matched } = await this.link.request<ListResult>("list", { refs: [needle], limit: RESOLVE_LIMIT });
      const beeId = resolveBeeIn(views, needle, matched ?? views.length);
      const found = views.find((view) => view.bee?.id === beeId);
      if (found && !this.roster.view(beeId)) this.roster.setView(beeId, found);
      this.openSession(beeId, false);
    } catch (error) {
      this.done(1);
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    }
  }

  private openSession(beeId: string, fromList: boolean): void {
    this.session?.feed?.close();
    this.session = new SessionState(beeId, fromList);
    void this.openFeed(this.session);
    void this.refreshPending(this.session);
    this.draw();
  }

  private async refreshPending(session: SessionState): Promise<void> {
    try {
      const pending = await this.link.request<MailPendingResult>("mail.pending", { beeId: session.beeId, limit: 50 });
      session.pending = pending.messages;
      session.pendingMore = pending.hasMore;
      this.draw();
    } catch {
      return;
    }
  }

  private async openFeed(session: SessionState): Promise<void> {
    const view = this.roster.view(session.beeId);
    if (!view?.bee || !this.link.live) return;
    session.feed?.close();
    session.opened = true;
    session.logPath = view.bee.sessionLogPath ?? null;
    const feed = new TranscriptFeed(session.beeId, view.bee.agent, this.link, {
      rows: (rows, placement) => {
        if (this.session !== session) return;
        session.add(rows, placement);
        this.draw();
      },
      note: (text) => {
        session.note = text;
        this.draw();
      },
    }, this.transcriptRoot);
    session.feed = feed;
    try {
      await feed.open(session.logPath);
    } catch (error) {
      session.opened = false;
      session.note = `Could not open the transcript: ${error instanceof Error ? error.message : String(error)}`;
      this.draw();
    }
  }

  private async older(session: SessionState): Promise<void> {
    try {
      await session.feed?.older();
    } catch (error) {
      session.note = `Could not load earlier history: ${error instanceof Error ? error.message : String(error)}`;
      this.draw();
    }
  }

  private leaveSession(session: SessionState): void {
    const unsettled = session.unsettled.length;
    const now = Date.now();
    if (unsettled > 0 && now - session.leaveWarnedAt > LEAVE_AGAIN_MS) {
      session.leaveWarnedAt = now;
      session.status = `${unsettled} ${unsettled === 1 ? "act is" : "acts are"} not confirmed yet. Ctrl-C again to ${session.fromList ? "leave" : "quit"} anyway.`;
      this.draw();
      return;
    }
    session.feed?.close();
    this.session = null;
    if (!session.fromList) {
      const report = this.unsettledReportFor(session);
      this.done(0);
      for (const line of report) process.stderr.write(`${line}\n`);
      return;
    }
    this.draw();
  }

  private unsettledReportFor(session: SessionState): string[] {
    return session.unsettled.map((record) => `${actLabel(record.item.act)} (key ${record.item.key}) was not confirmed when skep closed`);
  }

  draw(): void {
    if (this.drawTimer || this.finished) return;
    this.drawTimer = setTimeout(() => {
      this.drawTimer = null;
      this.guard(() => this.screen.draw(this.session ? this.sessionFrameNow(this.session) : this.listFrameNow()));
    }, 16);
  }

  private listEntries(): ReturnType<Roster["entries"]> {
    const entries = this.roster.entries();
    const found = this.selectedId === null ? -1 : entries.findIndex((entry) => entry.beeId === this.selectedId);
    this.selectedIndex = found >= 0 ? found : Math.max(0, Math.min(this.selectedIndex, entries.length - 1));
    this.selectedId = entries[this.selectedIndex]?.beeId ?? null;
    return entries;
  }

  private listFrameNow(): ReturnType<typeof listFrame> {
    const entries = this.listEntries();
    return listFrame({ entries, selected: this.selectedIndex, banners: this.banners(), now: Date.now(), note: this.note }, this.screen.rows, this.screen.columns);
  }

  private sessionFrameNow(session: SessionState): ReturnType<typeof sessionFrame> {
    session.layout(this.screen.columns);
    const view = this.roster.view(session.beeId);
    const question = this.roster.question(session.beeId);
    session.shownQuestionId = question?.id ?? null;
    const bee = view?.bee;
    const title = bee ? `${bee.name}  ${bee.handle ?? bee.id.slice(0, 8)}  ${bee.agent}` : session.beeId;
    const width = this.screen.columns;
    const strips: string[] = [];
    if (session.note) strips.push(...wrapText(session.note, width));
    strips.push(...questionStrip(question, width, Math.max(3, Math.floor(this.screen.rows / 3))));
    strips.push(...queueStrip(session.pending, session.pendingMore, width));
    for (const record of session.acts.slice(-ACT_LINES)) strips.push(record.line);
    if (session.retryable && session.composer.empty) strips.push("  Enter on an empty line sends the unconfirmed message again with the same key, so it cannot land twice.");
    if (session.status) strips.push(...wrapText(session.status, width));
    const composer = composerLines(session.composer, width, `message ${bee?.name ?? "this session"} · Tab urgency · Alt-Enter new line`);
    const lane = this.sender.lane === "apiary" ? " via Apiary" : "";
    return sessionFrame({
      title,
      state: view ? stateWord(view.view, question !== null) : "",
      banners: this.banners(),
      strips,
      composer: composer.lines,
      composerCursor: composer.cursor,
      hint: fitHint([`Enter send${lane}`, `Ctrl-C ${session.composer.empty ? (session.fromList ? "back" : "quit") : "clear"}`, "Esc Esc interrupt", "Tab urgency", "/help", `Ctrl-O ${session.expanded ? "previews" : "all output"}`, "Ctrl-X Ctrl-E editor", "PgUp scroll"], width),
    }, { lines: session.lines, scroll: session.scroll, more: session.feed?.hasOlder ? "older" : "start" }, this.screen.rows, width);
  }

  private onInput(chunk: string): void {
    for (const event of this.keys.push(chunk)) {
      if (this.session) this.onSessionKey(this.session, event);
      else this.onListKey(event);
    }
  }

  private moveSelection(step: number): void {
    const entries = this.listEntries();
    if (entries.length === 0) return;
    this.selectedIndex = Math.max(0, Math.min(entries.length - 1, this.selectedIndex + step));
    this.selectedId = entries[this.selectedIndex]!.beeId;
  }

  private onListKey(event: KeyEvent): void {
    this.note = null;
    if (event.type === "text") {
      if (event.text === "q") return this.done(0);
      if (event.text === "j") this.moveSelection(1);
      if (event.text === "k") this.moveSelection(-1);
    } else if (event.type === "key") {
      if (event.name === "ctrl-c") return this.done(0);
      if (event.name === "down") this.moveSelection(1);
      if (event.name === "up") this.moveSelection(-1);
      if (event.name === "enter") {
        this.listEntries();
        if (this.selectedId !== null && this.roster.view(this.selectedId)) return this.openSession(this.selectedId, true);
      }
    }
    this.draw();
  }

  private onSessionKey(session: SessionState, event: KeyEvent): void {
    if (event.type === "key") {
      const page = Math.max(1, this.screen.rows - 10);
      if (event.name === "pageup") {
        session.scroll = Math.min(session.lines.length, session.scroll + page);
        if (session.scroll + this.screen.rows >= session.lines.length) void this.older(session);
        return this.draw();
      }
      if (event.name === "pagedown") {
        session.scroll = Math.max(0, session.scroll - page);
        return this.draw();
      }
      if (event.name === "ctrl-o") {
        session.toggleExpanded();
        session.status = session.expanded ? "Showing all tool output · Ctrl-O shows previews again" : null;
        return this.draw();
      }
      if (event.name === "end" && session.composer.empty) {
        session.scroll = 0;
        return this.draw();
      }
      if (event.name === "enter" && session.composer.empty) {
        const retry = session.retryable;
        if (retry) {
          void this.perform(session, retry.item);
          return this.draw();
        }
      }
    }
    this.onComposerAction(session, session.composer.key(event, Date.now()));
  }

  private onComposerAction(session: SessionState, action: ComposerAction): void {
    switch (action.type) {
      case "leave":
        return this.leaveSession(session);
      case "interrupt":
        void this.perform(session, keyed({ kind: "interrupt", beeId: session.beeId }));
        break;
      case "editor": {
        const edited = editInEditor(session.composer.text, (fn) => this.screen.suspend(fn));
        this.keys.flushPending();
        if (edited !== null) session.composer.set(edited);
        break;
      }
      case "send":
        session.scroll = 0;
        session.status = null;
        void this.perform(session, keyed({ kind: "send", beeId: session.beeId, body: action.text, urgency: action.urgency }));
        break;
      case "command":
        if (this.command(session, action.name, action.arg)) session.composer.clear();
        break;
      case "changed":
      case "ignored":
        break;
    }
    this.draw();
  }

  private command(session: SessionState, name: string, arg: string): boolean {
    const beeId = session.beeId;
    session.status = null;
    const urgency = URGENCY_COMMANDS[name];
    if (urgency !== undefined) {
      if (arg.length > 0) {
        session.status = "Urgency takes no text. Press Tab (or type /now alone), then write the message.";
        return false;
      }
      session.composer.urgency = urgency;
      session.status = null;
      return true;
    }
    switch (name) {
      case "interrupt":
      case "revive":
        void this.perform(session, keyed({ kind: name, beeId }));
        return true;
      case "stop":
      case "archive": {
        const now = Date.now();
        if (!session.confirm || session.confirm.name !== name || now > session.confirm.until) {
          session.confirm = { name, until: now + CONFIRM_MS };
          const who = this.roster.view(beeId)?.bee?.name ?? "this session";
          session.status = name === "stop" ? `Stop ${who}'s runtime? Type /stop again within 10 s to confirm.` : `Archive ${who}? Type /archive again within 10 s to confirm.`;
          return true;
        }
        session.confirm = null;
        session.status = null;
        void this.perform(session, keyed({ kind: name, beeId }));
        return true;
      }
      case "edit": {
        const edited = editInEditor(arg, (fn) => this.screen.suspend(fn));
        this.keys.flushPending();
        session.composer.set(edited ?? arg);
        if (edited === null) session.status = "The editor did not finish; your text is back in the composer.";
        return false;
      }
      case "question": {
        const question = this.roster.question(beeId);
        if (!question) {
          session.status = "This session has no open question.";
          return true;
        }
        session.status = [`Question ${question.id}:`, question.text, ...(question.options ?? []).map((option, index) => `#${index + 1} ${option}`)].join("\n");
        return true;
      }
      case "answer": {
        const question = this.roster.question(beeId);
        if (!question || question.id !== session.shownQuestionId) {
          session.status = question ? "The question changed while you typed. Read the new one, then answer again." : "This session has no open question now.";
          return false;
        }
        const chosen = answerFor(question, arg);
        if ("error" in chosen) {
          session.status = chosen.error;
          return false;
        }
        void this.perform(session, keyed({ kind: "answer", beeId, questionId: question.id, answer: chosen.answer }));
        return true;
      }
      case "cancel": {
        const target = cancelTarget(session.pending, arg);
        if ("error" in target) {
          session.status = target.error;
          return false;
        }
        void this.perform(session, keyed({ kind: "cancel", beeId, messageId: target.messageId }));
        return true;
      }
      case "help":
        session.status = "Tab cycles urgency (next, now, when idle) · /answer #<n> or words · /question · /cancel <#> · /interrupt · /stop and /archive (asked twice) · /revive · /edit · start with // to send a message that begins with a slash";
        return true;
      default:
        session.status = `/${name} is not a command, so nothing was sent. To send it as a message, start it with //.`;
        return false;
    }
  }

  private perform(session: SessionState, item: KeyedAct): Promise<void> {
    let record = session.acts.find((existing) => existing.item.key === item.key);
    const lane = this.sender.lane === "apiary" ? "Apiary" : "Honeybee";
    if (record) {
      record.state = "sending";
      record.line = `… ${actLabel(item.act)} sending again with the same key through ${lane}`;
    } else {
      record = { item, state: "sending", line: `… ${actLabel(item.act)} waiting to send through ${lane}` };
      session.acts.push(record);
      if (session.acts.length > 50) session.acts = [...session.unsettled, ...session.acts.slice(-ACT_LINES)];
    }
    const current = record;
    this.draw();
    session.chain = session.chain.then(async () => {
      current.line = `… ${actLabel(item.act)} sending through ${this.sender.lane === "apiary" ? "Apiary" : "Honeybee"}`;
      this.draw();
      let outcome: ActOutcome;
      try {
        outcome = await this.sender.run(item);
      } catch (error) {
        outcome = { status: "unconfirmed", lane: this.sender.lane, message: error instanceof Error ? error.message : String(error) };
      }
      current.state = outcome.status;
      current.line = outcomeLine(item.act, outcome);
      if (item.act.kind === "send" && (outcome.status === "refused" || outcome.status === "unsent")) restoreText(session.composer, item.act.body);
      if (item.act.kind === "send" || item.act.kind === "cancel") void this.refreshPending(session);
      this.draw();
    });
    return session.chain;
  }
}

export function restoreText(composer: Composer, body: string): void {
  composer.set(composer.empty ? body : `${body}\n\n${composer.text}`);
}

export function outcomeLine(act: Act, outcome: ActOutcome): string {
  const through = outcome.lane === "apiary" ? "through Apiary" : "straight to Honeybee";
  if (outcome.status === "done") {
    const id = (outcome.result as { messageId?: unknown } | null)?.messageId;
    const what = act.kind === "send" && typeof id === "number" ? `message #${id}` : actLabel(act);
    const accepted = `✓ ${what} ${outcome.deduped ? "was already accepted" : "accepted"}`;
    if (outcome.resumed) return `${accepted}: ${outcome.resumed}, so it was finished straight to Honeybee with the same key`;
    return `${accepted} ${through}`;
  }
  if (outcome.status === "unconfirmed") return `? ${actLabel(act)} not confirmed ${through}: ${outcome.message}`;
  if (outcome.status === "unsent") return `✗ ${actLabel(act)} not sent, ${through} is not answering${act.kind === "send" ? "; your text is back in the composer" : ""}`;
  return `✗ ${actLabel(act)} refused ${through}: ${outcome.message}${act.kind === "send" ? "; your text is back in the composer" : ""}`;
}
