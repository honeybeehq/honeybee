import { callerHelloFor, resolveDaemonTarget } from "../../cli/src/target.ts";
import type { QuestionRow } from "../../core/src/types.ts";
import { RpcError, type ViewResult } from "../../daemon/src/protocol.ts";
import { KeyParser, type KeyEvent } from "./keys.ts";
import { HivedLink, stateLine, type LinkState } from "./link.ts";
import { listFrame } from "./listView.ts";
import { CLIENT_NAME } from "./name.ts";
import { Roster, refreshFor } from "./roster.ts";
import { TtyScreen, type Screen } from "./term.ts";

export interface Options {
  dataDir?: string;
  socket?: string;
  session?: string;
}

export function parseArgs(argv: readonly string[]): Options | { help: true } | { version: true } {
  const options: Options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    const value = (): string => {
      const next = argv[index + 1];
      if (next === undefined || next.startsWith("--")) throw new Error(`${arg} needs a value`);
      index += 1;
      return next;
    };
    if (arg === "--help" || arg === "-h") return { help: true };
    if (arg === "--version" || arg === "-v") return { version: true };
    if (arg === "--data-dir") options.dataDir = value();
    else if (arg === "--socket") options.socket = value();
    else if (arg.startsWith("-")) throw new Error(`unknown flag ${arg}`);
    else if (options.session === undefined) options.session = arg;
    else throw new Error(`one session at a time; got ${options.session} and ${arg}`);
  }
  return options;
}

const USAGE = [
  `Usage: ${CLIENT_NAME} [session] [--data-dir dir] [--socket path]`,
  "  no session: the live list, sessions that need you on top",
  "  session:    a handle, unique name or id prefix",
].join("\n");

const VIEW_COALESCE_MS = 50;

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
  private done: (code: number) => void = () => undefined;
  readonly link: HivedLink;
  private readonly screen: Screen;

  constructor(screen: Screen, link: (app: App) => HivedLink) {
    this.screen = screen;
    this.link = link(this);
  }

  run(): Promise<number> {
    return new Promise((resolve) => {
      this.done = (code) => {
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
    this.draw();
  }

  onEvents(rows: Parameters<typeof refreshFor>[0]): void {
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
    this.draw();
  }

  banners(): string[] {
    const line = stateLine(this.linkState);
    if (line === null) return [];
    const when = this.lastLiveAt === null ? "" : ` Showing what it said at ${new Date(this.lastLiveAt).toLocaleTimeString()}.`;
    return [`${line}${when}`];
  }

  draw(): void {
    if (this.drawTimer) return;
    this.drawTimer = setTimeout(() => {
      this.drawTimer = null;
      const entries = this.roster.entries();
      this.selected = Math.max(0, Math.min(this.selected, entries.length - 1));
      this.screen.draw(listFrame({ entries, selected: this.selected, banners: this.banners(), now: Date.now(), note: this.note }, this.screen.rows, this.screen.columns));
    }, 16);
  }

  private onInput(chunk: string): void {
    for (const event of this.keys.push(chunk)) this.onKey(event);
  }

  private onKey(event: KeyEvent): void {
    this.note = null;
    if (event.type === "text") {
      if (event.text === "q") return this.done(0);
      if (event.text === "j") this.selected += 1;
      if (event.text === "k") this.selected -= 1;
    } else if (event.type === "key") {
      if (event.name === "ctrl-c") return this.done(0);
      if (event.name === "down") this.selected += 1;
      if (event.name === "up") this.selected -= 1;
    }
    this.draw();
  }
}

export async function runSkep(argv: string[]): Promise<number> {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`${CLIENT_NAME}: ${error instanceof Error ? error.message : String(error)}\n${USAGE}\n`);
    return 2;
  }
  if ("help" in parsed) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if ("version" in parsed) {
    process.stdout.write(`${CLIENT_NAME} 0.0.1\n`);
    return 0;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    process.stderr.write(`${CLIENT_NAME}: needs a terminal; use hive for scripts\n`);
    return 2;
  }
  const target = resolveDaemonTarget({ ...(parsed.dataDir ? { dataDirFlag: parsed.dataDir } : {}), ...(parsed.socket ? { socketFlag: parsed.socket } : {}) });
  const app = new App(new TtyScreen(), (self) => new HivedLink(
    { socketPath: target.cfg.socketPath, dataDir: target.cfg.dataDir, caller: callerHelloFor(target, false) },
    { snapshot: (snapshot) => self.onSnapshot(snapshot.views, snapshot.questions), events: (rows) => self.onEvents(rows), state: (state) => self.onState(state) },
  ));
  return app.run();
}
