import { resolveBeeIn } from "../../cli/src/main.ts";
import type { AuditRow, QuestionRow } from "../../core/src/types.ts";
import { RpcError, type ListResult, type ViewResult } from "../../daemon/src/protocol.ts";
import { KeyParser, type KeyEvent } from "./keys.ts";
import { HivedLink, stateLine, type LinkState } from "./link.ts";
import { listFrame } from "./listView.ts";
import { Roster, refreshFor } from "./roster.ts";
import { sessionFrame, stateWord } from "./sessionView.ts";
import type { Screen } from "./term.ts";
import { TranscriptFeed, type Row } from "./transcript.ts";
import { rowLines } from "./transcriptView.ts";

const VIEW_COALESCE_MS = 50;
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
  readonly beeId: string;
  readonly fromList: boolean;

  constructor(beeId: string, fromList: boolean) {
    this.beeId = beeId;
    this.fromList = fromList;
  }

  layout(width: number): void {
    if (width === this.width) return;
    this.width = width;
    this.lines = rowLines(this.rows, width);
  }

  add(rows: Row[], placement: "append" | "prepend" | "reset"): void {
    if (placement === "reset") {
      this.rows = rows;
      this.lines = rowLines(rows, this.width);
      this.scroll = 0;
      return;
    }
    const added = rowLines(rows, this.width);
    if (placement === "prepend") {
      this.rows = [...rows, ...this.rows];
      this.lines = [...added, ...this.lines];
      return;
    }
    this.rows.push(...rows);
    this.lines.push(...added);
    if (this.scroll > 0) this.scroll += added.length;
  }
}

export interface AppDeps {
  screen: Screen;
  link: (app: App) => HivedLink;
  transcriptRoot: string;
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

  constructor(deps: AppDeps) {
    this.screen = deps.screen;
    this.transcriptRoot = deps.transcriptRoot;
    this.link = deps.link(this);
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
    this.linkState = state;
    if (state.kind === "live") this.lastLiveAt = Date.now();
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
      const path = this.roster.view(session.beeId)?.bee?.sessionLogPath ?? null;
      if (session.opened && path !== session.logPath) void this.openFeed(session);
    }
    this.draw();
  }

  banners(): string[] {
    const line = stateLine(this.linkState);
    if (line === null) return [];
    const when = this.lastLiveAt === null ? "" : ` Showing what it said at ${new Date(this.lastLiveAt).toLocaleTimeString()}.`;
    return [`${line}${when}`];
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
    this.draw();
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
    return sessionFrame({
      title,
      state: view ? stateWord(view.view, question !== null) : "",
      banners: this.banners(),
      strips,
      composer: [""],
      composerCursor: null,
      hint: "PgUp/PgDn scroll · End follow · Ctrl-C back",
    }, { lines: session.lines, scroll: session.scroll, more: session.feed?.hasOlder ? "older" : "start" }, this.screen.rows);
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
    if (event.type !== "key") return;
    const page = Math.max(1, this.screen.rows - 8);
    switch (event.name) {
      case "ctrl-c":
        return this.closeSession();
      case "pageup":
        session.scroll = Math.min(session.lines.length, session.scroll + page);
        if (session.scroll + this.screen.rows >= session.lines.length) void session.feed?.older();
        break;
      case "pagedown":
        session.scroll = Math.max(0, session.scroll - page);
        break;
      case "end":
        session.scroll = 0;
        break;
      default:
        return;
    }
    this.draw();
  }
}
