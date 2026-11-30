import { resolveBeeIn } from "../../cli/src/main.ts";
import type { AuditRow, MailPendingMessage, MailPendingResult, QuestionRow } from "../../core/src/types.ts";
import { RpcError, type ListResult, type ViewResult } from "../../daemon/src/protocol.ts";
import { actLabel, keyed, type Act, type ActOutcome } from "./acts.ts";
import { Composer, composerLines, type ComposerAction } from "./composer.ts";
import { editInEditor } from "./editor.ts";
import { KeyParser, type KeyEvent } from "./keys.ts";
import { HivedLink, stateLine, type LinkState } from "./link.ts";
import { Sender, type KernelExecution } from "./sender.ts";
import { listFrame } from "./listView.ts";
import { Roster, refreshFor } from "./roster.ts";
import { fitHint, sessionFrame, stateWord } from "./sessionView.ts";
import type { Screen } from "./term.ts";
import { TranscriptFeed, type Row } from "./transcript.ts";
import { TranscriptRenderer } from "./transcriptView.ts";
import { answerFor, cancelTarget, queueStrip, questionStrip } from "./strips.ts";

const VIEW_COALESCE_MS = 50;
export const REEXEC_EXIT = 75;
export const APIARY_DOWN = "Apiary is not running. Messages go straight to Honeybee; Inbox, proofs and landing are unavailable.";
const RESOLVE_LIMIT = 64;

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
  pending: MailPendingMessage[] = [];
  pendingMore = false;
  readonly beeId: string;
  readonly fromList: boolean;

  constructor(beeId: string, fromList: boolean) {
    this.beeId = beeId;
    this.fromList = fromList;
  }

  expanded = false;
  private renderer = new TranscriptRenderer({ width: 80, expanded: false });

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
  private selected = 0;
  private linkState: LinkState = { kind: "connecting" };
  private lastLiveAt: number | null = null;
  private dirtyViews = new Set<string>();
  private questionsDirty = false;
  private refreshTimer: NodeJS.Timeout | null = null;
  private drawTimer: NodeJS.Timeout | null = null;
  private note: string | null = null;
  private session: SessionState | null = null;
  private pendingSession: string | null = null;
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
        this.session?.feed?.close();
        this.link.stop();
        this.screen.leave();
        resolve(code);
      };
      this.screen.enter();
      this.screen.onResize(() => this.draw());
      this.screen.onInput((chunk) => this.onInput(chunk));
      setInterval(() => this.draw(), 5000).unref();
      this.link.start();
      this.draw();
    });
  }

  onState(state: LinkState): void {
    if (state.kind === "mismatch" && this.onMismatch()) return this.done(REEXEC_EXIT);
    this.linkState = state;
    if (state.kind === "live") {
      this.lastLiveAt = Date.now();
      if (this.session?.status?.includes("Honeybee is not answering")) this.session.status = "Honeybee is answering again; press Enter to send your text.";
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
    if (session && beeIds.includes(session.beeId)) void this.refreshPending(session);
    if (session && beeIds.includes(session.beeId)) {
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
      this.screen.leave();
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      this.done(1);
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

  private closeSession(): void {
    const session = this.session;
    if (!session) return;
    session.feed?.close();
    this.session = null;
    if (!session.fromList) return this.done(0);
    this.draw();
  }

  draw(): void {
    if (this.drawTimer) return;
    this.drawTimer = setTimeout(() => {
      this.drawTimer = null;
      this.screen.draw(this.session ? this.sessionFrameNow(this.session) : this.listFrameNow());
    }, 16);
  }

  private listFrameNow(): ReturnType<typeof listFrame> {
    const entries = this.roster.entries();
    this.selected = Math.max(0, Math.min(this.selected, entries.length - 1));
    return listFrame({ entries, selected: this.selected, banners: this.banners(), now: Date.now(), note: this.note }, this.screen.rows, this.screen.columns);
  }

  private sessionFrameNow(session: SessionState): ReturnType<typeof sessionFrame> {
    session.layout(this.screen.columns);
    const view = this.roster.view(session.beeId);
    const question = this.roster.question(session.beeId);
    const bee = view?.bee;
    const title = bee ? `${bee.name}  ${bee.handle ?? bee.id.slice(0, 8)}  ${bee.agent}` : session.beeId;
    const strips: string[] = [];
    if (session.note) strips.push(session.note);
    strips.push(...questionStrip(question, this.screen.columns));
    strips.push(...queueStrip(session.pending, session.pendingMore, this.screen.columns));
    if (session.status) strips.push(session.status);
    const composer = composerLines(session.composer, this.screen.columns, `message ${bee?.name ?? "this session"} · Alt-Enter new line · /now /queue urgency`);
    const lane = this.sender.lane === "apiary" ? " via Apiary" : "";
    return sessionFrame({
      title,
      state: view ? stateWord(view.view, question !== null) : "",
      banners: this.banners(),
      strips,
      composer: composer.lines,
      composerCursor: composer.cursor,
      hint: fitHint([`Enter send${lane}`, `Ctrl-C ${session.composer.empty ? (session.fromList ? "back" : "quit") : "clear"}`, "Esc Esc interrupt", "/help", `Ctrl-O ${session.expanded ? "previews" : "all output"}`, "Ctrl-X Ctrl-E editor", "PgUp scroll"], this.screen.columns),
    }, { lines: session.lines, scroll: session.scroll, more: session.feed?.hasOlder ? "older" : "start" }, this.screen.rows, this.screen.columns);
  }

  private onInput(chunk: string): void {
    for (const event of this.keys.push(chunk)) {
      if (this.session) this.onSessionKey(this.session, event);
      else this.onListKey(event);
    }
  }

  private onListKey(event: KeyEvent): void {
    this.note = null;
    if (event.type === "text") {
      if (event.text === "q") return this.done(0);
      if (event.text === "j") this.selected += 1;
      if (event.text === "k") this.selected -= 1;
    } else if (event.type === "key") {
      if (event.name === "ctrl-c") return this.done(0);
      if (event.name === "down") this.selected += 1;
      if (event.name === "up") this.selected -= 1;
      if (event.name === "enter") {
        const entry = this.roster.entries()[this.selected];
        if (entry) return this.openSession(entry.beeId, true);
      }
    }
    this.draw();
  }

  private onSessionKey(session: SessionState, event: KeyEvent): void {
    if (event.type === "key") {
      const page = Math.max(1, this.screen.rows - 10);
      if (event.name === "pageup") {
        session.scroll = Math.min(session.lines.length, session.scroll + page);
        if (session.scroll + this.screen.rows >= session.lines.length) void session.feed?.older();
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
    }
    this.onComposerAction(session, session.composer.key(event, Date.now()));
  }

  private onComposerAction(session: SessionState, action: ComposerAction): void {
    switch (action.type) {
      case "leave":
        return this.closeSession();
      case "interrupt":
        void this.perform(session, { kind: "interrupt", beeId: session.beeId });
        break;
      case "editor": {
        const edited = editInEditor(session.composer.text, (fn) => this.screen.suspend(fn));
        this.keys.flushPending();
        if (edited !== null) session.composer.set(edited);
        break;
      }
      case "send":
        session.scroll = 0;
        void this.perform(session, { kind: "send", beeId: session.beeId, body: action.text, urgency: action.urgency }, action.text);
        break;
      case "command":
        this.command(session, action.name, action.arg);
        break;
      case "changed":
      case "ignored":
        break;
    }
    this.draw();
  }

  private command(session: SessionState, name: string, arg: string): void {
    const beeId = session.beeId;
    switch (name) {
      case "interrupt":
      case "stop":
      case "revive":
      case "archive":
        void this.perform(session, { kind: name, beeId });
        return;
      case "edit": {
        const edited = editInEditor(arg, (fn) => this.screen.suspend(fn));
        if (edited !== null) session.composer.set(edited);
        return;
      }
      case "answer": {
        const question = this.roster.question(beeId);
        const chosen = answerFor(question, arg);
        if ("error" in chosen) {
          session.status = chosen.error;
          return;
        }
        void this.perform(session, { kind: "answer", beeId, questionId: question!.id, answer: chosen.answer });
        return;
      }
      case "cancel": {
        const target = cancelTarget(session.pending, arg);
        if ("error" in target) {
          session.status = target.error;
          return;
        }
        void this.perform(session, { kind: "cancel", beeId, messageId: target.messageId });
        return;
      }
      case "help":
        session.status = "/now /queue /next urgency · /answer · /cancel <#> · /interrupt · /stop /revive /archive · /edit · //text sends a literal slash";
        return;
      default:
        session.status = `Unknown command /${name}. Start with // to send a message that begins with a slash.`;
    }
  }

  private async perform(session: SessionState, act: Act, restore?: string): Promise<void> {
    const item = keyed(act);
    const lane = this.sender.lane === "apiary" ? "Apiary" : "Honeybee";
    session.status = `Sending ${actLabel(act)} through ${lane}…`;
    this.draw();
    const outcome = await this.sender.run(item);
    session.status = outcomeLine(act, outcome);
    if (outcome.status === "refused" && restore !== undefined && session.composer.empty) session.composer.set(restore);
    if (act.kind === "send" || act.kind === "cancel") void this.refreshPending(session);
    this.draw();
  }
}

export function outcomeLine(act: Act, outcome: ActOutcome): string {
  const through = outcome.lane === "apiary" ? "through Apiary" : "straight to Honeybee (Apiary is not running)";
  if (outcome.status === "done") {
    const id = (outcome.result as { messageId?: unknown } | null)?.messageId;
    const what = act.kind === "send" && typeof id === "number" ? `message #${id}` : actLabel(act);
    const accepted = `✓ ${what} ${outcome.deduped ? "was already accepted" : "accepted"}`;
    if (outcome.resumed) return `${accepted}: ${outcome.resumed}, so it was finished straight to Honeybee with the same key`;
    return `${accepted} ${through}`;
  }
  if (outcome.status === "unconfirmed") return `? ${actLabel(act)} not confirmed ${through}: ${outcome.message}`;
  return `✗ ${actLabel(act)} refused ${through}: ${outcome.message}`;
}
