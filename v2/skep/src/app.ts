import { resolveBeeIn } from "../../cli/src/main.ts";
import type { MailPendingMessage, MailPendingResult, QuestionRow } from "../../core/src/types.ts";
import { RpcError, type ListResult, type NodeHarnessesResult, type SpawnResult, type ViewResult } from "../../daemon/src/protocol.ts";
import { actLabel, keyed, type Act, type ActOutcome, type KeyedAct } from "./acts.ts";
import { Composer, URGENCY_COMMANDS, type ComposerAction, type Urgency } from "./composer.ts";
import { composerCard } from "./composerView.ts";
import { PathIndex } from "./paths.ts";
import { editInEditor } from "./editor.ts";
import { attachmentFolder, discardStaged, pastedImages, readClipboard, storeImage, writeClipboard, type ImageFile } from "./attachments.ts";
import { KeyParser, type KeyEvent } from "./keys.ts";
import { HivedLink, stateLine, type LinkState } from "./link.ts";
import { Sender, type KernelExecution } from "./sender.ts";
import { LIST_TABS, filterEntries, inTab, listFrame, needsYou, nextNeedingYou, type ListTab } from "./listView.ts";
import { Switcher } from "./switcher.ts";
import { FALLBACK_HARNESS, NewSessionForm, formDefaults, formFrame, offeredHarnesses, type SessionSource, type SpawnRequest } from "./newSession.ts";
import { Roster, openQuestions, refreshFor, type Change, type OpenQuestion } from "./roster.ts";
import { fitHint, sessionFrame, sessionHelp, stateWord, type TranscriptWindow } from "./sessionView.ts";
import { OWN_MARK, line, lines, ownSpan, span, type Line, type Screen, type Style } from "./term.ts";
import { writeErr } from "./text.ts";
import { TranscriptFeed, type Row } from "./transcript.ts";
import { TranscriptRenderer, wrapText, type Asking } from "./transcriptView.ts";
import type { NameOf } from "./envelope.ts";
import { answerFor, cancelTarget, flat, queueStrip, permissionCard, questionLines, questionStrip } from "./strips.ts";

const VIEW_COALESCE_MS = 50;
export const REEXEC_EXIT = 75;
export const CRASH_EXIT = 70;
export const APIARY_DOWN = "Apiary is not running. Messages go straight to Honeybee; Inbox, proofs and landing are unavailable.";
const RESOLVE_LIMIT = 64;
const STRAIGHT = "Messages go straight to Honeybee; Inbox, proofs and landing are unavailable.";
const KERNEL_REFUSALS: Readonly<Record<string, string>> = {
  not_a_plain_file: `Apiary's endpoint file is a link or not a plain file, so skep does not use it. ${STRAIGHT}`,
  not_yours: `Apiary's endpoint file belongs to another user, so skep does not use it. ${STRAIGHT}`,
  readable_by_others: `Apiary's endpoint file can be read by other users, so skep does not use it. ${STRAIGHT}`,
  wrong_instance: `The program answering on Apiary's port is not the kernel named in its endpoint file, so skep does not use it. ${STRAIGHT}`,
  unresponsive: `Apiary stopped responding. ${STRAIGHT}`,
  silent: `The program on Apiary's port took skep's hello three times without answering, so skep stopped sending it until Apiary's endpoint file changes. ${STRAIGHT}`,
};
export const ACT_LINES = 4;
export const SETTLED_SHOWN_MS = 5000;
export const FAILED_SHOWN_MS = 120_000;
export const LEAVE_AGAIN_MS = 3000;
export const CONFIRM_MS = 10_000;
export const MAX_ROWS = 4000;
export const TRIM_BATCH = 500;
export const SPAWN_TIMEOUT_MS = 30_000;
export const WHEEL_LINES = 3;
const CHORD_STATUS = "Ctrl-X … Ctrl-X interrupts the turn · Ctrl-E opens the editor";
const CHORD_PASTE_STATUS = `${CHORD_STATUS} · Ctrl-O opens the paste`;
const MOUSE_ON_STATUS = "The mouse wheel scrolls. To select text, hold Shift (Ghostty), Option (iTerm2) or Fn (Terminal.app) while you drag, or type /mouse to turn the wheel off.";
const MOUSE_OFF_STATUS = "The mouse wheel is off, so a plain drag selects text. Alt-↑/↓ and PgUp/PgDn still scroll; /mouse turns the wheel back on.";

export type ActState = "sending" | "done" | "refused" | "unsent" | "unconfirmed" | "taken" | "held";

export interface ActRecord {
  number: number;
  item: KeyedAct;
  state: ActState;
  text: string;
  settledAt?: number;
}

export interface SessionCarry {
  beeId: string;
  draft: string;
  command: boolean;
  urgency: Urgency;
  unconfirmed: KeyedAct[];
  held?: KeyedAct[];
  returned: string[];
}

export interface Carry {
  open: string | null;
  sessions: SessionCarry[];
  reason: string;
}

export class SessionState {
  rows: Row[] = [];
  lines: Line[] = [];
  width = 0;
  scroll = 0;
  note: string | null = null;
  opened = false;
  logPath: string | null = null;
  feed: TranscriptFeed | null = null;
  readonly composer: Composer;
  status: string | null = null;
  pending: MailPendingMessage[] = [];
  pendingMore = false;
  answerBinding: OpenQuestion | "none" | null = null;
  overlay: { question: OpenQuestion | null; lines: Line[]; scroll: number; pick: number | null } | null = null;
  switcher: Switcher | null = null;
  confirm: { name: string; until: number } | null = null;
  leaveWarnedAt = -Infinity;
  heldReturns: string[] = [];
  cwd: string | null = null;
  cwdLooked = false;
  readonly beeId: string;
  readonly fromList: boolean;
  readonly acts: ActRecord[];
  expanded = false;
  private renderer = new TranscriptRenderer({ width: 80, expanded: false });
  private readonly nameOf: NameOf;
  private agent: string | undefined;

  get asking(): Asking | null {
    const asking = this.renderer.asking;
    return asking && this.lines[this.lines.length - asking.lines.length] === asking.lines[0] ? asking : null;
  }

  constructor(beeId: string, fromList: boolean, acts: ActRecord[], nameOf: NameOf = () => null, composer = new Composer()) {
    this.beeId = beeId;
    this.composer = composer;
    this.fromList = fromList;
    this.acts = acts;
    this.nameOf = nameOf;
  }

  layout(width: number, agent?: string): void {
    if (width === this.width && agent === this.agent) return;
    this.width = width;
    this.agent = agent;
    this.rebuild();
  }

  toggleExpanded(): void {
    this.expanded = !this.expanded;
    this.scroll = 0;
    this.rebuild();
  }

  private rebuild(): void {
    this.renderer = new TranscriptRenderer({ width: this.width, expanded: this.expanded, nameOf: this.nameOf, ...(this.agent ? { agent: this.agent } : {}) });
    this.lines = this.renderer.rows(this.rows);
  }

  dropped = false;

  get full(): boolean {
    return this.rows.length >= MAX_ROWS;
  }

  add(rows: Row[], placement: "append" | "prepend" | "reset"): void {
    if (placement === "reset") {
      this.rows = rows.slice(-MAX_ROWS);
      this.dropped = rows.length > MAX_ROWS;
      this.scroll = 0;
      this.rebuild();
      return;
    }
    if (placement === "prepend") {
      const room = Math.max(0, MAX_ROWS - this.rows.length);
      this.rows = [...rows.slice(-room), ...this.rows];
      this.rebuild();
      return;
    }
    for (const row of rows) this.rows.push(row);
    if (this.rows.length > MAX_ROWS) {
      this.rows = this.rows.slice(-(MAX_ROWS - TRIM_BATCH));
      this.dropped = true;
      this.rebuild();
      return;
    }
    const added = this.renderer.rows(rows);
    for (const value of added) this.lines.push(value);
    if (this.scroll > 0) this.scroll += added.length;
  }
}

function pendingLines(lines: readonly Line[], asking: Asking, width: number): Line[] {
  const at = lines.length - asking.lines.length;
  const call = asking.call && lines[at - 1] === asking.call ? asking.call : null;
  const loud = call ? [call.map((part) => ({ ...part, style: part.style === "dim" ? undefined : part.style }))] : [];
  return [...lines.slice(0, at - loud.length), ...loud, ...permissionCard(asking, width)];
}

export interface AppDeps {
  screen: Screen;
  link: (app: App) => HivedLink;
  transcriptRoot: string;
  dataDir?: string | null;
  kernel?: KernelExecution | null;
  onMismatch?: () => { restart: boolean; reason: string };
  carry?: Carry | null;
}

const ACT_STYLE: Readonly<Record<ActState, Style | undefined>> = { sending: "dim", done: "dim", refused: "red", unsent: "red", unconfirmed: "yellow", taken: "dim", held: "yellow" };

export class App {
  private readonly roster = new Roster();

  private beeName(ref: string): string | null {
    const bee = this.roster.view(ref)?.bee ?? this.roster.entries().find((entry) => entry.handle === ref)?.view.bee;
    const name = typeof bee?.name === "string" && bee.name.length > 0 ? bee.name : null;
    const handle = typeof bee?.handle === "string" && bee.handle.length > 0 ? bee.handle : null;
    return name !== null && !/-[0-9a-f]{12,}$/.test(name) ? name : handle ?? name;
  }
  private readonly keys = new KeyParser();
  private readonly acts = new Map<string, ActRecord[]>();
  private readonly returned = new Map<string, string[]>();
  private readonly composers = new Map<string, Composer>();
  private readonly pathIndex = new PathIndex();

  private get parked(): Map<string, string> {
    const out = new Map<string, string>();
    for (const [beeId, composer] of this.composers) if (beeId !== this.session?.beeId && !composer.empty) out.set(beeId, composer.outgoing);
    return out;
  }
  private listTab: ListTab = "all";
  private listFilter: string | null = null;
  private mouseOn = true;
  private readonly sendChains = new Map<string, Promise<void>>();
  private actNumber = 0;
  private selectedId: string | null = null;
  private selectedIndex = 0;
  private selectionLost = false;
  private linkState: LinkState = { kind: "connecting" };
  private lastLiveAt: number | null = null;
  private dirtyViews = new Set<string>();
  private questionsDirty = false;
  private refreshTimer: NodeJS.Timeout | null = null;
  private drawTimer: NodeJS.Timeout | null = null;
  private note: string | null = null;
  private notice: string | null = null;
  private session: SessionState | null = null;
  private pendingSession: string | null = null;
  private restartPending = false;
  private quitWarnedAt = -Infinity;
  private finished = false;
  private editing = false;
  private form: NewSessionForm | null = null;
  private listHelp = false;
  private harnesses: string[] | null = null;
  private harnessLoad: Promise<void> | null = null;
  private lastStarted: SessionSource | null = null;
  private done: (code: number) => void = () => undefined;
  readonly link: HivedLink;
  private readonly screen: Screen;
  private readonly transcriptRoot: string;
  private readonly dataDir: string | null;
  private readonly sender: Sender;
  private readonly kernel: KernelExecution | null;
  private readonly onMismatch: () => { restart: boolean; reason: string };
  private readonly carried: Carry | null;

  constructor(deps: AppDeps) {
    this.onMismatch = deps.onMismatch ?? (() => ({ restart: false, reason: "no installed runtime holds another client" }));
    this.screen = deps.screen;
    this.transcriptRoot = deps.transcriptRoot;
    this.dataDir = deps.dataDir ?? null;
    this.link = deps.link(this);
    this.kernel = deps.kernel ?? null;
    this.sender = new Sender(this.link, this.kernel);
    this.carried = deps.carry ?? null;
  }

  run(session?: string): Promise<number> {
    this.pendingSession = session ?? this.carried?.open ?? null;
    if (this.carried) {
      this.notice = this.carried.reason;
      for (const carried of this.carried.sessions) {
        for (const item of carried.unconfirmed) this.record(carried.beeId, item, "unconfirmed", `? ${describeAct(item.act)} not confirmed before skep restarted`);
        for (const item of carried.held ?? []) this.record(carried.beeId, item, "held", heldText(item.act, "held"));
        this.sender.markHanded([...carried.unconfirmed, ...(carried.held ?? [])].map((item) => item.key));
        if (carried.returned.length > 0) this.returned.set(carried.beeId, [...carried.returned]);
      }
    }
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
    return this.session?.composer.outgoing ?? "";
  }

  carry(reason: string): Carry {
    const open = this.session;
    const ids = new Set<string>([...this.acts.keys(), ...this.returned.keys(), ...this.parked.keys(), ...(open ? [open.beeId] : [])]);
    const sessions: SessionCarry[] = [];
    for (const beeId of ids) {
      const unconfirmed = (this.acts.get(beeId) ?? []).filter((record) => record.state === "unconfirmed" || record.state === "sending").map((record) => record.item);
      const held = (this.acts.get(beeId) ?? []).filter((record) => record.state === "held").map((record) => record.item);
      const returned = [...(this.parked.has(beeId) ? [this.parked.get(beeId)!] : []), ...(this.returned.get(beeId) ?? [])];
      const isOpen = open?.beeId === beeId;
      if (!isOpen && unconfirmed.length === 0 && held.length === 0 && returned.length === 0) continue;
      sessions.push({ beeId, draft: isOpen ? open.composer.outgoing : "", command: isOpen ? open.composer.isCommand : false, urgency: isOpen ? open.composer.urgency : "next", unconfirmed, held, returned });
    }
    return { open: open?.beeId ?? null, sessions, reason };
  }

  carryReport(carry: Carry): string[] {
    const out: string[] = [];
    for (const session of carry.sessions) {
      if (session.draft) out.push(`Unsent draft for session ${session.beeId}:\n${session.draft}`);
      for (const text of session.returned) out.push(`Text for session ${session.beeId} that was not sent:\n${text}`);
      for (const item of session.unconfirmed) out.push(`${actLabel(item.act)} to session ${session.beeId} was not confirmed (key ${item.key})${item.act.kind === "send" ? `. Its text:\n${item.act.body}` : ""}`);
    }
    return out;
  }

  private allUnsettled(): ActRecord[] {
    return [...this.acts.values()].flat().filter((record) => record.state === "sending" || record.state === "unconfirmed" || record.state === "held");
  }

  private carryApplied = false;

  unsettledReport(): string[] {
    const out = this.allUnsettled().map((record) => describeUnsettled(record));
    if (this.carried && !this.carryApplied) for (const carried of this.carried.sessions) if (carried.draft) out.push(`Unsent draft for session ${carried.beeId}, carried over from before skep restarted:\n${carried.draft}`);
    for (const [beeId, texts] of this.returned) for (const text of texts) out.push(`Text for session ${beeId} that was not sent:\n${text}`);
    for (const [beeId, text] of this.parked) out.push(`Unsent draft for session ${beeId}:\n${text}`);
    return out;
  }

  crash(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    const draft = this.draft();
    const unsettled = this.unsettledReport();
    this.done(CRASH_EXIT);
    writeErr(`skep stopped because of an error: ${message}`);
    if (draft.length > 0) writeErr(`Your unsent text was:\n${draft}`);
    for (const text of unsettled) writeErr(text);
  }

  private guard(fn: () => void): void {
    try {
      fn();
    } catch (error) {
      this.crash(error);
    }
  }

  private sessionActs(beeId: string): ActRecord[] {
    let list = this.acts.get(beeId);
    if (!list) {
      list = [];
      this.acts.set(beeId, list);
    }
    return list;
  }

  onState(state: LinkState): void {
    if (state.kind === "mismatch") {
      const decision = this.onMismatch();
      this.linkState = state;
      if (decision.restart) {
        this.restartPending = true;
        this.maybeRestart();
        return this.draw();
      }
      this.notice = `${stateLine(state)} ${decision.reason}.`;
      return this.draw();
    }
    this.linkState = state;
    if (state.kind === "live") {
      if (this.notice?.startsWith("Honeybee speaks")) this.notice = null;
      this.lastLiveAt = Date.now();
      if (this.session) void this.refreshPending(this.session);
    }
    this.draw();
  }

  private maybeRestart(): void {
    if (!this.restartPending) return;
    if (this.editing) {
      this.notice = "Honeybee was updated; skep restarts into the new client when you leave the editor.";
      return;
    }
    if (this.allUnsettled().some((record) => record.state === "sending")) {
      this.notice = "Honeybee was updated; skep restarts into the new client once the act in flight settles.";
      return;
    }
    this.done(REEXEC_EXIT);
  }

  onSnapshot(views: ViewResult[], questions: OpenQuestion[]): void {
    this.roster.load({ views, questions });
    this.lastLiveAt = Date.now();
    if (this.pendingSession !== null) void this.openNamed(this.pendingSession);
    else if (this.session && !this.session.opened) void this.openFeed(this.session);
    this.draw();
  }

  onEvents(rows: Change[]): void {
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
        this.roster.setQuestions(openQuestions((await this.link.request<{ questions: QuestionRow[] }>("question.list", { open: true })).questions));
      } catch {
        this.questionsDirty = true;
      }
    }
    const session = this.session;
    if (session && beeIds.includes(session.beeId)) {
      void this.refreshPending(session);
      const path = this.roster.view(session.beeId)?.bee?.sessionLogPath ?? null;
      if (session.opened && (path !== session.logPath || session.feed?.awaitingLog)) void this.openFeed(session);
    }
    this.draw();
  }

  banners(): string[] {
    const banners: string[] = [];
    if (this.notice) banners.push(this.notice);
    if (!this.kernel?.answering) banners.push(KERNEL_REFUSALS[this.kernel?.refusal ?? ""] ?? APIARY_DOWN);
    const state = stateLine(this.linkState);
    if (state === null || this.linkState.kind === "mismatch") return banners;
    const when = this.lastLiveAt === null ? "" : ` Showing what it said at ${new Date(this.lastLiveAt).toLocaleTimeString()}.`;
    return [...banners, `${state}${when}`];
  }

  private async openNamed(needle: string): Promise<void> {
    this.pendingSession = null;
    try {
      const { views, matched } = await this.link.request<ListResult>("list", { refs: [needle], limit: RESOLVE_LIMIT });
      const beeId = resolveBeeIn(views, needle, matched ?? views.length);
      const found = views.find((view) => view.bee?.id === beeId);
      if (found && !this.roster.view(beeId)) this.roster.setView(beeId, found);
      this.openSession(beeId, false);
      const carried = this.carried?.sessions.find((entry) => entry.beeId === beeId);
      this.carryApplied = true;
      if (carried && this.session) {
        if (carried.draft) this.session.composer.set(carried.draft, carried.command);
        this.session.composer.urgency = carried.urgency;
      }
    } catch (error) {
      const report = this.carried && !this.carryApplied ? this.carryReport(this.carried) : [];
      this.carryApplied = true;
      this.done(1);
      writeErr(error instanceof Error ? error.message : String(error));
      for (const text of report) writeErr(text);
    }
  }

  private openSession(beeId: string, fromList: boolean): void {
    const previous = this.session;
    previous?.feed?.close();
    let composer = this.composers.get(beeId);
    if (!composer) {
      composer = new Composer();
      this.composers.set(beeId, composer);
    }
    composer.paths = (partial) => this.pathIndex.list(this.roster.view(beeId)?.bee?.cwd ?? (this.session?.beeId === beeId ? this.session.cwd : null), partial);
    this.session = new SessionState(beeId, fromList, this.sessionActs(beeId), (id) => this.beeName(id), composer);
    const returned = this.returned.get(beeId);
    if (returned?.length) {
      this.returned.delete(beeId);
      restoreText(composer, returned.join("\n\n"));
      this.session.status = "Text that was refused or not sent while you were away is back in the composer.";
    }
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
        this.guard(() => session.add(rows, placement));
        this.draw();
      },
      note: (text) => {
        session.note = text;
        this.draw();
      },
    }, this.transcriptRoot, this.dataDir);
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
    if (session.full) {
      session.note = `skep keeps the newest ${MAX_ROWS} transcript rows in memory; earlier history is not loaded.`;
      return this.draw();
    }
    try {
      await session.feed?.older();
    } catch (error) {
      session.note = `Could not load earlier history: ${error instanceof Error ? error.message : String(error)}`;
      this.draw();
    }
  }

  private backToList(session: SessionState): void {
    const unsettled = session.acts.filter((record) => record.state === "sending" || record.state === "unconfirmed").length;
    const now = Date.now();
    if (unsettled > 0 && now - session.leaveWarnedAt > LEAVE_AGAIN_MS) {
      session.leaveWarnedAt = now;
      session.status = `${unsettled} ${unsettled === 1 ? "act is" : "acts are"} not confirmed. They stay listed here when you come back. Esc or Ctrl-L again goes back.`;
      this.draw();
      return;
    }
    session.feed?.close();
    session.overlay = null;
    session.switcher = null;
    this.session = null;
    this.selectedId = session.beeId;
    this.listEntries();
    this.draw();
  }

  private quitFromSession(session: SessionState): void {
    const unsettled = this.allUnsettled().length;
    const now = Date.now();
    if (now - this.quitWarnedAt > LEAVE_AGAIN_MS) {
      this.quitWarnedAt = now;
      session.status = unsettled > 0 ? `${unsettled} ${unsettled === 1 ? "act is" : "acts are"} not confirmed; skep will print them. Ctrl-C again quits.` : "Ctrl-C again quits skep; your sessions keep running. Esc goes back to the list.";
      this.draw();
      return;
    }
    this.quit();
  }

  signalled(signal: string): void {
    const report = this.unsettledReport();
    const draft = this.draft();
    this.done(0);
    writeErr(`skep closed on ${signal}.`);
    if (draft) writeErr(`Your unsent text was:\n${draft}`);
    for (const text of report) writeErr(text);
  }

  private quit(): void {
    const report = this.unsettledReport();
    this.done(0);
    for (const text of report) writeErr(text);
  }

  draw(): void {
    if (this.drawTimer || this.finished) return;
    this.drawTimer = setTimeout(() => {
      this.drawTimer = null;
      this.guard(() => this.screen.draw(this.form ? formFrame(this.form, this.banners(), this.screen.rows, this.screen.columns) : this.session?.switcher ? this.session.switcher.frame(this.roster.entries(), Date.now(), this.screen.rows, this.screen.columns, this.banners().flatMap((banner) => lines(wrapText(banner, this.screen.columns), "yellow"))) : this.session ? this.sessionFrameNow(this.session) : this.listFrameNow()));
    }, 16);
  }

  private listEntries(): ReturnType<Roster["entries"]> {
    const entries = filterEntries(inTab(this.roster.entries(), this.listTab), this.listFilter ?? "");
    const narrowed = this.listTab !== "all" || this.listFilter !== null;
    if (this.selectedId === null || (narrowed && !entries.some((entry) => entry.beeId === this.selectedId))) {
      this.selectedIndex = Math.max(0, Math.min(this.selectedIndex, entries.length - 1));
      this.selectedId = entries[this.selectedIndex]?.beeId ?? null;
      this.selectionLost = false;
      return entries;
    }
    const found = entries.findIndex((entry) => entry.beeId === this.selectedId);
    this.selectionLost = found < 0;
    if (found >= 0) this.selectedIndex = found;
    return entries;
  }

  private listFrameNow(): ReturnType<typeof listFrame> {
    const entries = this.listEntries();
    const note = this.note ?? (this.selectionLost ? "The session you had chosen left the list. ↑/↓ to choose another." : null);
    return listFrame({ entries, total: this.roster.entries(), tab: this.listTab, filter: this.listFilter, selected: this.selectionLost ? -1 : this.selectedIndex, banners: this.banners(), now: Date.now(), note, help: this.listHelp }, this.screen.rows, this.screen.columns);
  }

  private ackRecord(session: SessionState): ActRecord | null {
    const now = Date.now();
    const last = session.acts.at(-1);
    if (!last || last.item.act.kind !== "send") return null;
    if (last.state === "sending") return last;
    return last.state === "done" && now - (last.settledAt ?? now) < SETTLED_SHOWN_MS ? last : null;
  }

  private actLines(session: SessionState, skip: ActRecord | null = null): Line[] {
    const now = Date.now();
    const shown = session.acts.filter((record, index) => {
      if (record === skip) return false;
      if (skip && record.state === "done" && record.item.act.kind === "send") return false;
      if (record.state === "sending" || record.state === "unconfirmed" || record.state === "held") return true;
      if (index < session.acts.length - ACT_LINES) return false;
      const age = now - (record.settledAt ?? now);
      return record.state === "refused" || record.state === "unsent" ? age < FAILED_SHOWN_MS : age < SETTLED_SHOWN_MS;
    });
    const out: Line[] = shown.map((record) => {
      const numbered = record.state === "unconfirmed" || record.state === "held";
      return [ownSpan(numbered ? `${OWN_MARK} ${record.number}` : OWN_MARK, ACT_STYLE[record.state] ?? "dim"), span(` ${record.text}`, ACT_STYLE[record.state])];
    });
    const retry = session.acts.find((record) => record.state === "unconfirmed");
    if (retry) out.push(line(`  /resend ${retry.number} sends it again with the same key, so Honeybee keeps one copy · /take ${retry.number} puts its text back in the composer`, "dim"));
    return out;
  }

  private settle(record: ActRecord): void {
    record.settledAt = Date.now();
    const wait = record.state === "refused" || record.state === "unsent" ? FAILED_SHOWN_MS : SETTLED_SHOWN_MS;
    setTimeout(() => this.draw(), wait + 50).unref();
  }

  private sessionFrameNow(session: SessionState): ReturnType<typeof sessionFrame> {
    const view = this.roster.view(session.beeId);
    session.layout(this.screen.columns, view?.bee ? flat(view.bee.agent, 16) : undefined);
    const question = this.roster.question(session.beeId);
    const bee = view?.bee;
    const width = this.screen.columns;
    const title = bee ? [flat(bee.name, 40), bee.handle ? flat(bee.handle, 12) : "", flat(bee.agent, 16)].filter(Boolean).join("  ") : "this session";
    const strips: Line[] = [];
    if (session.note) strips.push(...lines(wrapText(session.note, width), "dim"));
    if (!session.overlay) strips.push(...questionStrip(question, width, Math.max(3, Math.floor(this.screen.rows / 4))));
    if (session.overlay?.question && session.overlay.question.id !== question?.id) strips.push(line("  The question in this view is no longer open. Esc closes it.", "warn"));
    if (session.answerBinding && session.answerBinding !== "none" && session.composer.isCommand) strips.push(line(`  this answer is for: “${flat(session.answerBinding.text, width - 24)}”`, "cyan"));
    const asking = view?.view.working ? session.asking : null;
    const queued = queueStrip(session.pending, session.pendingMore, width);
    if (queued.length > 0) strips.push([], ...queued);
    const ack = this.ackRecord(session);
    strips.push(...this.actLines(session, ack));
    if (session.status) strips.push(...lines(wrapText(session.status, width)));
    const composer = composerCard(session.composer, width, {
      name: flat(bee?.name ?? "this session", 30),
      state: view ? stateWord(view.view, question !== null, asking !== null) : null,
      working: view?.view.working ?? false,
      asked: question !== null,
      queued: session.pending.length,
      ack: ack ? span(ack.text, ack.state === "done" ? undefined : "dim") : null,
      leave: session.overlay ? "close" : "back",
      screenRows: this.screen.rows,
      wide: width >= 100,
    });
    const asked = session.overlay?.question;
    const body: TranscriptWindow = session.overlay && !asked
      ? { lines: session.overlay.lines, scroll: session.overlay.scroll, more: "none", top: true }
      : session.overlay && asked
      ? { lines: [line(asked.id === question?.id ? "The open question" : "This question is no longer open", asked.id === question?.id ? "title" : "warn"), ...session.overlay.lines, line(asked.id === question?.id && asked.options?.length ? "↑/↓ choose an option · Enter answers · Esc closes" : "Esc closes this view", "dim")], scroll: session.overlay.scroll, more: "none" as const }
      : { lines: asking ? pendingLines(session.lines, asking, width) : session.lines, scroll: session.scroll, more: session.dropped || session.full ? "none" as const : session.feed?.hasOlder ? "older" as const : "start" as const };
    return sessionFrame({
      title,
      state: { text: "" },
      banners: this.banners(),
      strips,
      composer: composer.lines,
      composerCursor: composer.cursor,
      hint: null,
    }, body, this.screen.rows, width);
  }

  private async edit(session: SessionState, text: string, command: boolean, failed: string): Promise<void> {
    this.editing = true;
    session.heldReturns = [];
    let edited: string | null = null;
    try {
      edited = await editInEditor(text, { leave: () => this.screen.leave(), enter: () => { if (!this.finished) this.screen.enter(); } });
      this.keys.flushPending();
      if (edited === null) session.status = failed;
    } catch (error) {
      session.status = `${failed} (${error instanceof Error ? error.message : String(error)})`;
    } finally {
      this.editing = false;
      const held = session.heldReturns;
      session.heldReturns = [];
      const kept = edited ?? session.composer.text;
      const merged = [...held, kept].filter((part) => part.length > 0).join("\n\n");
      session.composer.set(merged, held.length === 0 && (edited === null ? session.composer.isCommand : command));
      if (held.length > 0) session.status = "Text that came back while the editor was open is above your edit.";
      this.maybeRestart();
      this.draw();
    }
  }

  private onInput(chunk: string): void {
    if (this.editing) return;
    for (const event of this.keys.push(chunk)) {
      if (this.form) this.onFormKey(this.form, event);
      else if (this.session) this.onSessionKey(this.session, event);
      else this.onListKey(event);
    }
  }

  private moveSelection(step: number): void {
    const entries = this.listEntries();
    if (entries.length === 0) return;
    this.selectedIndex = Math.max(0, Math.min(entries.length - 1, this.selectedIndex + (this.selectionLost ? 0 : step)));
    this.selectedId = entries[this.selectedIndex]!.beeId;
    this.selectionLost = false;
  }

  private quitFromList(): void {
    const unsettled = this.allUnsettled().length;
    const now = Date.now();
    if (unsettled > 0 && now - this.quitWarnedAt > LEAVE_AGAIN_MS) {
      this.quitWarnedAt = now;
      this.note = `${unsettled} ${unsettled === 1 ? "act is" : "acts are"} not confirmed; skep will print them. Press again to quit.`;
      return this.draw();
    }
    this.quit();
  }

  private jumpTo(index: number): void {
    const entries = this.listEntries();
    const entry = entries[index];
    if (!entry) return;
    this.selectedIndex = index;
    this.selectedId = entry.beeId;
    this.selectionLost = false;
  }

  private nextNeedingYou(): void {
    const entries = this.listEntries();
    const index = nextNeedingYou(entries, this.selectionLost ? -1 : this.selectedIndex);
    if (index === null) this.note = this.listTab === "all" && this.listFilter === null ? "No session needs you right now." : "No session in this list needs you right now.";
    else this.jumpTo(index);
  }

  private openChosen(): void {
    this.listEntries();
    if (this.selectionLost) {
      this.note = "The session you had chosen left the list; nothing was opened.";
      return this.draw();
    }
    if (this.selectedId === null || !this.roster.view(this.selectedId)) return this.draw();
    this.listFilter = null;
    this.openSession(this.selectedId, true);
  }

  private setFilter(text: string | null): void {
    this.listFilter = text;
    this.listEntries();
  }

  private onFilterKey(filter: string, event: KeyEvent): void {
    if (event.type === "text" || event.type === "paste") return this.setFilter(filter + event.text.replace(/\s+/g, " "));
    switch (event.name) {
      case "escape":
      case "ctrl-c":
        return this.setFilter(null);
      case "backspace":
        return this.setFilter(filter.length === 0 ? null : filter.slice(0, -1));
      case "ctrl-u":
        return this.setFilter("");
      case "ctrl-w":
        return this.setFilter(filter.replace(/\S+\s*$/, ""));
      case "enter":
        return this.openChosen();
      default:
        return this.onListMove(event);
    }
  }

  private onListMove(event: KeyEvent): void {
    if (event.type !== "key") return;
    if (event.name === "down" || event.name === "wheel-down") this.moveSelection(1);
    if (event.name === "up" || event.name === "wheel-up") this.moveSelection(-1);
    if (event.name === "ctrl-n") this.nextNeedingYou();
    if (event.name === "tab" || event.name === "shift-tab") {
      this.listTab = LIST_TABS[(LIST_TABS.indexOf(this.listTab) + (event.name === "tab" ? 1 : LIST_TABS.length - 1)) % LIST_TABS.length]!;
      this.listEntries();
    }
    const half = Math.max(3, Math.floor((this.screen.rows - 8) / 2));
    if (event.name === "pageup" || event.name === "ctrl-b" || event.name === "ctrl-u") this.moveSelection(-half);
    if (event.name === "pagedown" || event.name === "ctrl-f" || event.name === "ctrl-d") this.moveSelection(half);
    if (event.name === "home") this.jumpTo(0);
    if (event.name === "end") this.jumpTo(this.listEntries().length - 1);
  }

  private onListKey(event: KeyEvent): void {
    this.note = null;
    if (event.type === "key" && (event.name === "wheel-up" || event.name === "wheel-down") && this.listHelp) return;
    if (this.listHelp) {
      this.listHelp = false;
      if (!(event.type === "key" && event.name === "ctrl-c")) return this.draw();
    }
    if (this.listFilter !== null) {
      this.onFilterKey(this.listFilter, event);
      return this.draw();
    }
    if (event.type === "text") {
      if (event.text === "q") return this.quitFromList();
      if (event.text === "?") this.listHelp = true;
      if (event.text === "n") {
        this.listEntries();
        return this.openForm(this.selectionLost || this.selectedId === null ? null : this.sourceOf(this.selectedId), "");
      }
      if (event.text === "j") this.moveSelection(1);
      if (event.text === "k") this.moveSelection(-1);
      if (event.text === "/") this.setFilter("");
      if (/^[1-9]$/.test(event.text)) {
        const index = Number(event.text) - 1;
        if (index < this.listEntries().length) {
          this.jumpTo(index);
          return this.openChosen();
        }
        this.note = `There is no session ${event.text} in this list.`;
      }
      if (event.text === "g") this.jumpTo(0);
      if (event.text === "G") this.jumpTo(this.listEntries().length - 1);
    } else if (event.type === "key") {
      if (event.name === "ctrl-c") return this.quitFromList();
      if (event.name === "enter") return this.openChosen();
      if (event.name === "f1") this.listHelp = true;
      this.onListMove(event);
    }
    this.draw();
  }

  private onSwitcherKey(session: SessionState, switcher: Switcher, event: KeyEvent): void {
    const action = switcher.press(event, this.roster.entries());
    if (action.type === "open") {
      session.switcher = null;
      return this.openSession(action.beeId, session.fromList);
    }
    if (action.type === "close") session.switcher = null;
    this.draw();
  }

  private onSessionKey(session: SessionState, event: KeyEvent): void {
    if (session.switcher) return this.onSwitcherKey(session, session.switcher, event);
    if (event.type === "key") {
      const delta = scrollDelta(event.name, Math.max(1, this.screen.rows - 10));
      if (session.overlay && (event.name === "ctrl-c" || event.name === "escape" || event.name === "f1")) {
        session.overlay = null;
        return this.draw();
      }
      if ((event.name === "escape" && !session.composer.completion()) || event.name === "ctrl-l") return this.backToList(session);
      if (event.name === "f1") {
        const help = sessionHelp();
        session.overlay = { question: null, lines: help, scroll: help.length + 1, pick: null };
        return this.draw();
      }
      if (event.name === "ctrl-g") {
        session.scroll = 0;
        return this.draw();
      }
      const asked = session.overlay?.question;
      const options = asked && asked.id === this.roster.question(session.beeId)?.id && session.composer.empty ? asked.options ?? [] : [];
      if (session.overlay && options.length > 0 && (event.name === "up" || event.name === "down" || (event.name === "enter" && session.overlay.pick !== null))) {
        const overlay = session.overlay;
        if (event.name === "enter") {
          const chosen = options[overlay.pick!]!;
          session.overlay = null;
          this.perform(session, keyed({ kind: "answer", beeId: session.beeId, questionId: asked!.id, answer: chosen }));
          return this.draw();
        }
        overlay.pick = overlay.pick === null ? (event.name === "down" ? 0 : options.length - 1) : (overlay.pick + (event.name === "down" ? 1 : options.length - 1)) % options.length;
        overlay.lines = lines(questionLines(asked!, this.screen.columns, overlay.pick));
        return this.draw();
      }
      if (delta !== null && session.overlay) {
        session.overlay.scroll = Math.max(0, Math.min(session.overlay.lines.length, session.overlay.scroll + delta));
        return this.draw();
      }
      if (delta !== null) {
        session.scroll = Math.max(0, Math.min(session.lines.length, session.scroll + delta));
        if (delta > 0 && session.scroll + this.screen.rows >= session.lines.length) void this.older(session);
        return this.draw();
      }
      if (event.name === "ctrl-p") {
        session.switcher = new Switcher(session.beeId, this.roster.entries());
        return this.draw();
      }
      if (event.name === "ctrl-n") {
        const next = this.roster.entries().find((entry) => entry.beeId !== session.beeId && needsYou(entry));
        if (next) return this.openSession(next.beeId, session.fromList);
        session.status = "No other session needs you right now.";
        return this.draw();
      }
      if (event.name === "ctrl-o" && !session.composer.chordArmed(Date.now())) {
        session.toggleExpanded();
        session.status = session.expanded ? "Showing everything in full · Ctrl-O shows previews again" : null;
        return this.draw();
      }
      if (event.name === "end" && session.composer.empty) {
        session.scroll = 0;
        return this.draw();
      }
      if (event.name === "ctrl-v") {
        void this.pasteClipboard(session);
        return;
      }
    }
    if (session.status === CHORD_STATUS || session.status === CHORD_PASTE_STATUS) session.status = null;
    if ((event.type === "paste" || (event.type === "text" && event.text.length > 1)) && this.attachPasted(session, event.text)) return this.draw();
    this.onComposerAction(session, session.composer.key(event, Date.now()));
    this.bindAnswer(session);
  }

  private attachPasted(session: SessionState, text: string): boolean {
    const found = pastedImages(text);
    if (found.kind === "unreadable") {
      session.status = `${flat(found.path, 80)}: ${found.reason}; pasted as text.`;
      return false;
    }
    if (found.kind === "text") return false;
    if (!this.knowsCwd(session) && !session.cwdLooked) {
      void this.learnCwd(session).then(() => {
        if (this.session !== session) return;
        if (!this.attachPasted(session, text)) session.composer.key({ type: "paste", text }, Date.now());
        this.draw();
      });
      return true;
    }
    const target = this.attachmentFolder(session);
    if ("problem" in target) {
      session.status = `Image not attached: ${target.problem}. Pasted as text.`;
      return false;
    }
    try {
      for (const image of found.images.map((image) => storeImage(target.folder, image))) this.attachImage(session, image);
    } catch (error) {
      session.status = `Image not attached (${error instanceof Error ? error.message : String(error)}); pasted as text.`;
      return false;
    }
    return true;
  }

  private attachImage(session: SessionState, image: ImageFile): void {
    session.composer.attach(image);
  }

  private attachmentFolder(session: SessionState): ReturnType<typeof attachmentFolder> {
    return attachmentFolder(this.roster.view(session.beeId)?.bee?.cwd ?? session.cwd);
  }

  private knowsCwd(session: SessionState): boolean {
    return Boolean(this.roster.view(session.beeId)?.bee?.cwd ?? session.cwd);
  }

  private async learnCwd(session: SessionState): Promise<void> {
    if (this.knowsCwd(session) || session.cwdLooked) return;
    session.cwdLooked = true;
    try {
      session.cwd = (await this.link.request<ViewResult>("view", { beeId: session.beeId })).bee?.cwd ?? null;
    } catch {}
  }

  private async pasteClipboard(session: SessionState): Promise<void> {
    const clipboard = await readClipboard().catch((error: unknown) => ({ kind: "unavailable" as const, reason: error instanceof Error ? error.message : String(error) }));
    if (this.session !== session) {
      if (clipboard.kind === "image") discardStaged(clipboard.image);
      return;
    }
    if (clipboard.kind === "image") {
      await this.learnCwd(session);
      if (this.session !== session) return discardStaged(clipboard.image);
      const target = this.attachmentFolder(session);
      try {
        if ("problem" in target) session.status = `Image on the clipboard not attached: ${target.problem}.`;
        else this.attachImage(session, storeImage(target.folder, clipboard.image));
      } catch (error) {
        session.status = `Image on the clipboard not attached (${error instanceof Error ? error.message : String(error)}).`;
      } finally {
        discardStaged(clipboard.image);
      }
    } else if (clipboard.kind === "text") {
      if (!this.attachPasted(session, clipboard.text)) session.composer.key({ type: "paste", text: clipboard.text.replace(/\r\n?/g, "\n") }, Date.now());
    } else if (clipboard.kind === "empty") session.status = "The clipboard is empty.";
    else session.status = `Ctrl-V cannot read the clipboard here: ${clipboard.reason}. Paste text with your terminal's paste key.`;
    this.bindAnswer(session);
    this.draw();
  }

  private bindAnswer(session: SessionState): void {
    const typingAnswer = session.composer.isCommand && /^\/answer\b/.test(session.composer.text);
    if (!typingAnswer) {
      session.answerBinding = null;
      return;
    }
    if (session.answerBinding === null) session.answerBinding = session.overlay?.question ?? this.roster.question(session.beeId) ?? "none";
  }

  private onComposerAction(session: SessionState, action: ComposerAction): void {
    switch (action.type) {
      case "quit":
        return this.quitFromSession(session);
      case "interrupt":
        this.perform(session, keyed({ kind: "interrupt", beeId: session.beeId }));
        break;
      case "editor":
        void this.edit(session, session.composer.editable, session.composer.isCommand, "The editor did not finish; your text is unchanged.");
        break;
      case "send":
        session.scroll = 0;
        session.status = null;
        this.perform(session, keyed({ kind: "send", beeId: session.beeId, body: action.text, urgency: action.urgency }));
        break;
      case "command":
        if (this.command(session, action.name, action.arg)) session.composer.clear();
        break;
      case "chord":
        session.status = session.composer.chips().some((label) => session.composer.chip(label)?.kind === "paste") ? CHORD_PASTE_STATUS : CHORD_STATUS;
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
      return true;
    }
    switch (name) {
      case "interrupt":
      case "revive":
        this.perform(session, keyed({ kind: name, beeId }));
        return true;
      case "stop":
      case "archive": {
        const now = Date.now();
        if (!session.confirm || session.confirm.name !== name || now > session.confirm.until) {
          session.confirm = { name, until: now + CONFIRM_MS };
          const who = flat(this.roster.view(beeId)?.bee?.name ?? "this session", 40);
          session.status = name === "stop" ? `Stop ${who}'s runtime? Type /stop again within 10 s to confirm.` : `Archive ${who}? Type /archive again within 10 s to confirm.`;
          return true;
        }
        session.confirm = null;
        this.perform(session, keyed({ kind: name, beeId }));
        return true;
      }
      case "resend": {
        const number = Number(arg.replace(/^\[|\]$/g, ""));
        const record = session.acts.find((candidate) => candidate.number === number);
        if (record?.state === "held") {
          session.status = `Act ${number} is held by Apiary, which sends it itself when the computer it waits for answers, so skep does not send it again. /take ${number} asks Apiary to take it back.`;
          return false;
        }
        if (!record || record.state !== "unconfirmed") {
          session.status = record ? `Act ${number} is ${record.state}, so there is nothing to resend.` : "Say which: /resend <n>, the act's number.";
          return false;
        }
        this.perform(session, record.item);
        return true;
      }
      case "take": {
        const number = Number(arg.replace(/^\[|\]$/g, ""));
        const record = session.acts.find((candidate) => candidate.number === number);
        if (record && record.state === "held" && record.item.act.kind === "send") {
          void this.takeBackHeld(session, record);
          return true;
        }
        if (!record || record.state !== "unconfirmed" || record.item.act.kind !== "send") {
          session.status = record ? `Act ${number} is not an unconfirmed message, so there is no text to take back.` : "Say which: /take <n>, the act's number.";
          return false;
        }
        record.state = "taken";
        record.text = `${describeAct(record.item.act)} taken back into the composer; if it did land, sending it again makes a second copy`;
        this.settle(record);
        session.composer.clear();
        restoreText(session.composer, record.item.act.body);
        return false;
      }
      case "edit":
        session.composer.set(arg);
        void this.edit(session, arg, false, "The editor did not finish; your text is back in the composer.");
        return false;
      case "question": {
        const question = this.roster.question(beeId);
        if (!question) {
          session.status = "This session has no open question.";
          return true;
        }
        const body = lines(questionLines(question, this.screen.columns));
        session.overlay = { question, lines: body, scroll: body.length + 2, pick: null };
        return true;
      }
      case "answer": {
        const bound = session.answerBinding;
        const current = this.roster.question(beeId);
        if (bound === null || bound === "none") {
          session.status = current ? "There was no open question when you started this answer. Clear the line (Ctrl-C) and answer again." : "This session has no open question.";
          return false;
        }
        if (!current || current.id !== bound.id) {
          session.status = `This answer was written for “${flat(bound.text, 60)}”, which is no longer the open question${current ? `; the open question is now “${flat(current.text, 60)}”` : ""}. Nothing was sent. Clear the line (Ctrl-C) and answer again.`;
          return false;
        }
        const chosen = answerFor(bound, arg);
        if ("error" in chosen) {
          session.status = chosen.error;
          return false;
        }
        this.perform(session, keyed({ kind: "answer", beeId, questionId: bound.id, answer: chosen.answer }));
        return true;
      }
      case "cancel": {
        const target = cancelTarget(session.pending, arg);
        if ("error" in target) {
          session.status = target.error;
          return false;
        }
        this.perform(session, keyed({ kind: "cancel", beeId, messageId: target.messageId }));
        return true;
      }
      case "new":
        this.openForm(this.sourceOf(beeId), arg);
        return true;
      case "back":
      case "list":
        session.composer.clear();
        this.backToList(session);
        return false;
      case "sessions":
        session.switcher = new Switcher(session.beeId, this.roster.entries());
        return true;
      case "copy": {
        const reply = lastReply(session.rows);
        if (!reply) {
          session.status = "There is no reply in this transcript to copy yet.";
          return true;
        }
        const count = reply.split("\n").length;
        void writeClipboard(reply).then((copied) => {
          session.status = copied.ok ? `Copied the last reply (${count} ${count === 1 ? "line" : "lines"}).` : `Could not copy: ${copied.reason}.`;
          this.draw();
        });
        return true;
      }
      case "mouse":
        this.mouseOn = !this.mouseOn;
        this.screen.mouse(this.mouseOn);
        session.status = this.mouseOn ? MOUSE_ON_STATUS : MOUSE_OFF_STATUS;
        return true;
      case "help": {
        const help = sessionHelp();
        session.overlay = { question: null, lines: help, scroll: help.length + 1, pick: null };
        return true;
      }
      default:
        session.status = `/${flat(name, 30)} is not a command, so nothing was sent. To send it as a message, start it with //.`;
        return false;
    }
  }

  private async takeBackHeld(session: SessionState, record: ActRecord): Promise<void> {
    const act = record.item.act;
    if (act.kind !== "send") return;
    if (!this.kernel?.takeBack || !this.kernel.answering) {
      session.status = `Act ${record.number} stays with Apiary, which sends it when the computer it waits for answers. Apiary is not answering now, so it cannot be asked to take it back.`;
      return this.draw();
    }
    session.status = `Asking Apiary to take act ${record.number} back…`;
    this.draw();
    const answer = await this.kernel.takeBack(record.item.key);
    if ("ok" in answer && answer.ok) {
      record.state = "taken";
      record.text = `${describeAct(act)} taken back from Apiary before it was sent; its text is in the composer`;
      session.status = null;
      if (this.session === session) restoreText(session.composer, act.body);
      else this.returned.set(session.beeId, [...(this.returned.get(session.beeId) ?? []), act.body]);
    } else {
      const words = "unavailable" in answer ? `${answer.unavailable}.` : answer.error;
      session.status = `Act ${record.number} was not taken back: ${words} It stays with Apiary, so the text is not returned.`;
    }
    this.draw();
  }

  private sourceOf(beeId: string): SessionSource | null {
    const bee = this.roster.view(beeId)?.bee;
    return bee ? { agent: bee.agent, cwd: bee.cwd ?? "", substrate: bee.substrate ?? "hsr", args: bee.args ?? null } : null;
  }

  private loadHarnesses(): Promise<void> {
    this.harnessLoad ??= (async () => {
      try {
        const { harnesses } = await this.link.request<NodeHarnessesResult>("node.harnesses", {});
        this.harnesses = offeredHarnesses(harnesses);
        if (this.form && !this.form.busy) {
          this.form.offer(this.harnesses);
          this.draw();
        }
      } catch {
        return;
      } finally {
        this.harnessLoad = null;
      }
    })();
    return this.harnessLoad;
  }

  /** Opens the new-session form over the list or the open session, on the source session's harness, model and directory. */
  private openForm(source: SessionSource | null, prompt: string): void {
    const known = this.harnesses ?? [...new Set([source?.agent, this.lastStarted?.agent, FALLBACK_HARNESS].filter((agent): agent is string => typeof agent === "string" && agent.length > 0))];
    this.form = new NewSessionForm(formDefaults({ harnesses: known, source, last: this.lastStarted, cwd: process.cwd() }));
    if (prompt.length > 0) this.form.press({ type: "paste", text: prompt });
    if (this.harnesses === null) void this.loadHarnesses();
    this.draw();
  }

  private onFormKey(form: NewSessionForm, event: KeyEvent): void {
    const action = form.press(event);
    if (action.type === "cancel") this.form = null;
    if (action.type === "submit") {
      const request = form.request();
      if ("error" in request) {
        form.status = request.error;
        form.focus = request.field;
      } else void this.spawn(form, request);
    }
    this.draw();
  }

  private async spawn(form: NewSessionForm, request: SpawnRequest): Promise<void> {
    form.busy = true;
    form.status = `Starting ${flat(request.name, 40)} on ${request.agent} in ${request.cwd}…`;
    this.draw();
    let result: SpawnResult;
    try {
      result = await this.link.request<SpawnResult>("spawn", { ...request }, SPAWN_TIMEOUT_MS);
    } catch (error) {
      form.busy = false;
      const message = error instanceof Error ? error.message : String(error);
      form.status = error instanceof RpcError
        ? `Honeybee refused the new session: ${flat(message, 200)}`
        : `Not confirmed: ${flat(message, 200)}. Enter asks again with the same key, so Honeybee still starts only one session.`;
      return this.draw();
    }
    this.lastStarted = { agent: request.agent, cwd: request.cwd, substrate: "hsr", args: request.args ?? null };
    if (this.form === form) this.form = null;
    try {
      this.roster.setView(result.beeId, await this.link.request<ViewResult>("view", { beeId: result.beeId }));
    } catch {
      // The watch stream brings the view; the session opens on what the roster has.
    }
    this.selectedId = result.beeId;
    this.openSession(result.beeId, true);
    if (this.session) this.session.status = `Started ${flat(request.name, 40)} (${result.humanRef ?? result.handle ?? result.beeId.slice(0, 8)}) on ${request.agent}${result.messageId ? " with your first message" : ""}.`;
    this.draw();
  }

  private record(beeId: string, item: KeyedAct, state: ActState, text: string): ActRecord {
    const list = this.sessionActs(beeId);
    let record = list.find((existing) => existing.item.key === item.key);
    if (!record) {
      this.actNumber += 1;
      record = { number: this.actNumber, item, state, text };
      list.push(record);
      if (list.length > 50) {
        const keep = new Set([...list.filter((entry) => entry.state === "sending" || entry.state === "unconfirmed"), ...list.slice(-ACT_LINES)]);
        list.splice(0, list.length, ...list.filter((entry) => keep.has(entry)));
      }
    } else {
      record.state = state;
      record.text = text;
    }
    return record;
  }

  private perform(session: SessionState, item: KeyedAct): void {
    const beeId = session.beeId;
    const label = describeAct(item.act);
    const record = this.record(beeId, item, "sending", `… ${label} waiting to send`);
    this.draw();
    const run = async (): Promise<void> => {
      record.text = `… sending ${label}`;
      this.draw();
      let outcome: ActOutcome;
      try {
        outcome = await this.sender.run(item);
      } catch (error) {
        outcome = { status: "unconfirmed", lane: this.sender.lane, message: error instanceof Error ? error.message : String(error) };
      }
      record.state = outcome.status;
      record.text = outcomeLine(item.act, outcome);
      this.settle(record);
      if (item.act.kind === "send" && (outcome.status === "refused" || outcome.status === "unsent")) {
        const target = this.session?.beeId === beeId ? this.session : null;
        if (target && this.editing) target.heldReturns.push(item.act.body);
        else if (target) restoreText(target.composer, item.act.body);
        else {
          this.returned.set(beeId, [...(this.returned.get(beeId) ?? []), item.act.body]);
          record.text += " (its text goes back into the composer when you open this session)";
        }
      }
      if ((item.act.kind === "send" || item.act.kind === "cancel") && this.session?.beeId === beeId) void this.refreshPending(this.session);
      this.maybeRestart();
      this.draw();
    };
    if (item.act.kind !== "send") {
      void run();
      return;
    }
    const chain = (this.sendChains.get(beeId) ?? Promise.resolve()).then(run, run);
    this.sendChains.set(beeId, chain);
  }
}

export function scrollDelta(name: string, page: number): number | null {
  const half = Math.max(1, Math.floor(page / 2));
  const steps: Readonly<Record<string, number>> = { pageup: page, pagedown: -page, "ctrl-b": half, "ctrl-f": -half, "alt-up": WHEEL_LINES, "alt-down": -WHEEL_LINES, "wheel-up": WHEEL_LINES, "wheel-down": -WHEEL_LINES };
  return steps[name] ?? null;
}

function describeAct(act: Act): string {
  if (act.kind !== "send") return actLabel(act);
  const when = act.urgency === "now" ? " (now)" : act.urgency === "idle" ? " (when idle)" : "";
  return `“${flat(act.body, 40)}”${when}`;
}

function heldText(act: Act, reason: string): string {
  const waits = reason === "home_unreachable" ? "Home, which does not answer" : reason === "executor_offline" ? "the computer it is for, which is offline" : "the computer it is for";
  return `⏸ ${describeAct(act)} held by Apiary: it waits for ${waits} and Apiary sends it when that computer answers`;
}

function describeUnsettled(record: ActRecord): string {
  const act = record.item.act;
  if (record.state === "held") return `${actLabel(act)} to session ${act.beeId} is held by Apiary and will be sent when the computer it waits for answers (key ${record.item.key})${act.kind === "send" ? `. Its text:\n${act.body}` : ""}`;
  return `${actLabel(act)} to session ${act.beeId} was not confirmed (key ${record.item.key})${act.kind === "send" ? `. Its text:\n${act.body}` : ""}`;
}

export function lastReply(rows: readonly Row[]): string | null {
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const events = rows[index]!.events;
    for (let at = events.length - 1; at >= 0; at -= 1) {
      const event = events[at]!;
      if (event.kind === "message" && event.role === "assistant" && event.text.trim().length > 0) return event.text.trim();
    }
  }
  return null;
}

export function restoreText(composer: Composer, body: string): void {
  composer.set(composer.empty ? body : `${body}\n\n${composer.text}`);
}

export function outcomeLine(act: Act, outcome: ActOutcome): string {
  const label = describeAct(act);
  const lane = outcome.lane === "apiary" ? "Apiary" : "Honeybee";
  if (outcome.status === "done") {
    const verb = act.kind === "send" ? "sent" : "done:";
    const accepted = `✓ ${outcome.deduped ? `already ${verb}` : verb} ${label}`;
    if (outcome.resumed?.startsWith("this key already holds")) return `${accepted}: ${outcome.resumed}`;
    if (outcome.resumed) return `${accepted}: ${flat(outcome.resumed, 80)}, so it was finished straight to Honeybee with the same key`;
    return accepted;
  }
  if (outcome.status === "unconfirmed") return `? ${label} not confirmed: ${flat(outcome.message, 100)}`;
  if (outcome.status === "held") return heldText(act, outcome.message);
  if (outcome.status === "unsent") return `✗ ${label} not sent: ${lane} is not answering${act.kind === "send" ? "; the text is back in the composer" : ""}`;
  return `✗ ${label} refused: ${flat(outcome.message, 100)}${act.kind === "send" ? "; the text is back in the composer" : ""}`;
}
