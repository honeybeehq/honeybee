import { callerHelloFor, resolveDaemonTarget } from "../../cli/src/target.ts";
import { App, REEXEC_EXIT } from "./app.ts";
import { REEXEC_ENV, currentClient, ownPath, putCarry, reexecDecision, runReexec, takeCarry } from "./reexec.ts";
import { writeErr, writeOut } from "./text.ts";
import { KernelLink, kernelHome } from "./kernel.ts";
import { HivedLink } from "./link.ts";
import { LIST_KEYS } from "./listView.ts";
import { COMPOSER_KEYS, SESSION_COMMANDS, SESSION_KEYS, keyText } from "./sessionView.ts";
import { changes, openQuestions } from "./roster.ts";
import { CLIENT_NAME } from "./name.ts";
import { versionLine } from "./version.ts";
import { TtyScreen } from "./term.ts";

export interface Options {
  dataDir?: string;
  socket?: string;
  kernelHome?: string;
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
    else if (arg === "--kernel-home") options.kernelHome = value();
    else if (arg.startsWith("-")) throw new Error(`unknown flag ${arg}`);
    else if (options.session === undefined) options.session = arg;
    else throw new Error(`one session at a time; got ${options.session} and ${arg}`);
  }
  return options;
}

const USAGE = [
  `Usage: ${CLIENT_NAME} [session] [--data-dir dir] [--socket path] [--kernel-home dir]`,
  "  no session: the live list, sessions that need you on top",
  "  session:    a handle, unique name or id prefix",
  "",
  "In the list:",
  ...keyText(LIST_KEYS),
  "",
  "In a session:",
  ...keyText(SESSION_KEYS),
  "",
  "Writing a message:",
  ...keyText(COMPOSER_KEYS),
  "",
  "Session commands (/help lists them too):",
  ...keyText(SESSION_COMMANDS),
  "",
  "The mouse wheel scrolls, so a plain drag no longer selects text. Hold Shift (Ghostty),",
  "Option (iTerm2) or Fn (Terminal.app) while you drag, or type /mouse to turn the wheel off.",
  "",
  "New session (n in the list, /new [first message] in a session):",
  "  starts on the chosen session's agent, model and directory, or the last one skep started;",
  "  type an optional first message and press Enter. Tab/↑/↓ move between fields, ←/→ pick the agent,",
  "  Esc cancels. skep opens the new session once Honeybee accepts it.",
].join("\n");

export async function runSkep(argv: string[]): Promise<number> {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    writeErr(`${CLIENT_NAME}: ${error instanceof Error ? error.message : String(error)}\n${USAGE}`);
    return 2;
  }
  if ("help" in parsed) {
    writeOut(USAGE);
    return 0;
  }
  if ("version" in parsed) {
    writeOut(versionLine());
    return 0;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    writeErr(`${CLIENT_NAME}: needs a terminal; use hive for scripts`);
    return 2;
  }
  const target = resolveDaemonTarget({ ...(parsed.dataDir ? { dataDirFlag: parsed.dataDir } : {}), ...(parsed.socket ? { socketFlag: parsed.socket } : {}) });
  const own = ownPath();
  let reexecTarget: string | null = null;
  let reexecReason = "";
  let app: App | null = null;
  const kernel = new KernelLink(kernelHome(parsed.kernelHome), () => app?.draw());
  kernel.start();
  app = new App({
    screen: new TtyScreen(),
    kernel,
    carry: takeCarry(process.env),
    onMismatch: () => {
      const decision = reexecDecision(currentClient(target.cfg.dataDir), own, process.env[REEXEC_ENV]);
      if (decision.action === "stay") return { restart: false, reason: `skep stays on this client: ${decision.reason}` };
      reexecTarget = decision.target;
      reexecReason = "Honeybee was updated, so skep restarted into the client that came with it.";
      return { restart: true, reason: reexecReason };
    },
    transcriptRoot: target.cfg.transcriptSegments.storeDir,
    dataDir: target.cfg.dataDir,
    link: (self) => new HivedLink(
      { socketPath: target.cfg.socketPath, dataDir: target.cfg.dataDir, caller: callerHelloFor(target, false) },
      { snapshot: (snapshot) => self.onSnapshot(snapshot.views, openQuestions(snapshot.questions)), events: (rows) => self.onEvents(changes(rows)), state: (state) => self.onState(state) },
    ),
  });
  const crash = (error: unknown): void => app?.crash(error);
  process.on("uncaughtException", crash);
  process.on("unhandledRejection", crash);
  for (const signal of ["SIGHUP", "SIGTERM"] as const) process.once(signal, () => app?.signalled(signal));
  const code = await app.run(parsed.session);
  kernel.stop();
  if (code === REEXEC_EXIT && reexecTarget !== null) return runReexec(reexecTarget, argv, own, putCarry(app.carry(reexecReason)));
  return code;
}
