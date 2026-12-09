import { nativeNodeEnv } from "../../core/src/nodeRuntime.ts";
/**
 * Platform service management behind ONE interface (spec 04 behavior 6):
 * launchd (macOS) and a systemd user unit (Linux), with install / uninstall /
 * start / stop / status.
 *
 * All process execution goes through an injected ExecRunner — CI tests the
 * interface with a recording runner and never touches launchctl/systemctl;
 * the rendered service files are pure functions covered by snapshot tests.
 * Real service files are exercised only by the platform smokes (manual
 * checklist until CI owns it).
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

export type ExecRunner = (cmd: string, args: string[]) => Promise<ExecResult>;

export interface ServiceSpec {
  /** Service label / unit name (e.g. dev.honeybee.hive.v2). */
  label: string;
  /** Full argv of the daemon process (absolute paths — services have no PATH). */
  execArgs: string[];
  /** Daemon stdout/stderr destination. */
  logPath: string;
  workingDir?: string;
  /** Extra environment for the daemon (e.g. HIVE_V2_DATA_DIR). */
  env?: Record<string, string>;
}

export interface ServiceStatus {
  installed: boolean;
  running: boolean;
  detail: string;
}

export interface ServiceManager {
  readonly platform: "launchd" | "systemd";
  /** Absolute path of the service file this manager owns. */
  readonly servicePath: string;
  /** Render the service file contents (pure; snapshot-tested). */
  renderServiceFile(): string;
  /** Write the service file (and register it where the platform needs that). */
  install(): Promise<void>;
  uninstall(): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
  status(): Promise<ServiceStatus>;
}

export class ServiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ServiceError";
  }
}

function xmlEscape(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * The daemon serves user messages and Apiary over a Unix socket, not XPC.
 * Background (and the Standard default) throttle CPU/I/O under host load;
 * Adaptive cannot see our socket activity. Keep this UI dependency Interactive.
 */
export function renderLaunchdPlist(spec: ServiceSpec): string {
  const args = spec.execArgs.map((a) => `    <string>${xmlEscape(a)}</string>`).join("\n");
  const envBlock =
    spec.env && Object.keys(spec.env).length > 0
      ? `
  <key>EnvironmentVariables</key>
  <dict>
${Object.entries(nativeNodeEnv(spec.env))
  .map(([k, v]) => `    <key>${xmlEscape(k)}</key>\n    <string>${xmlEscape(v)}</string>`)
  .join("\n")}
  </dict>`
      : "";
  const cwdBlock = spec.workingDir
    ? `
  <key>WorkingDirectory</key>
  <string>${xmlEscape(spec.workingDir)}</string>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${xmlEscape(spec.label)}</string>
  <key>ProgramArguments</key>
  <array>
${args}
  </array>${envBlock}${cwdBlock}
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>ProcessType</key>
  <string>Interactive</string>
  <key>AbandonProcessGroup</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${xmlEscape(spec.logPath)}</string>
  <key>StandardErrorPath</key>
  <string>${xmlEscape(spec.logPath)}</string>
</dict>
</plist>
`;
}

/**
 * EX_CONFIG: the daemon persisted a Node-pin hold that only an operator can
 * repair. The systemd unit pairs `RestartPreventExitStatus` with this env so
 * the daemon uses it only under a unit that will not restart-spin on it; the
 * unit then shows `failed (status=78/CONFIG)` instead of a clean exit.
 */
export const HELD_EXIT_STATUS = 78;
export const HELD_EXIT_STATUS_ENV = "HIVE_V2_HELD_EXIT_STATUS";

function unitEscape(s: string): string {
  // systemd exec args: quote every arg; escape backslashes and quotes.
  return `"${s.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

/** Pure renderer: the systemd user unit. */
export function renderSystemdUnit(spec: ServiceSpec): string {
  const exec = spec.execArgs.map(unitEscape).join(" ");
  const env = { ...(spec.env ? nativeNodeEnv(spec.env) : {}), [HELD_EXIT_STATUS_ENV]: String(HELD_EXIT_STATUS) };
  const envLines = Object.entries(env)
    .map(([k, v]) => `Environment=${unitEscape(`${k}=${v}`)}\n`)
    .join("");
  const cwdLine = spec.workingDir ? `WorkingDirectory=${spec.workingDir}\n` : "";
  return `[Unit]
Description=Honeybee v2 hive daemon (${spec.label})

[Service]
Type=simple
ExecStart=${exec}
${cwdLine}${envLines}# Honeybee owns detached runner process groups; daemon stop/restart preserves them for re-adoption.
# Ephemeral workers are stopped during clean daemon shutdown, and explicit bee stop/delete reaps its runner group.
KillMode=process
UnsetEnvironment=ELECTRON_RUN_AS_NODE NODE_OPTIONS
Nice=0
IOSchedulingClass=best-effort
# Transient startup failures exit non-zero and restart; a persisted Node-pin hold exits ${HELD_EXIT_STATUS} and waits for repair.
Restart=on-failure
RestartSec=2
RestartPreventExitStatus=${HELD_EXIT_STATUS}
StandardOutput=append:${spec.logPath}
StandardError=append:${spec.logPath}

[Install]
WantedBy=default.target
`;
}

function xmlUnescape(s: string): string {
  return s.replaceAll("&quot;", '"').replaceAll("&gt;", ">").replaceAll("&lt;", "<").replaceAll("&amp;", "&");
}

function unitUnescape(s: string): string {
  return s.replaceAll('\\"', '"').replaceAll("\\\\", "\\");
}

export function serviceFileDataDir(contents: string): string | null {
  const unitArg = /"--data-dir" "((?:[^"\\]|\\.)*)"/.exec(contents);
  if (unitArg) return unitUnescape(unitArg[1] ?? "");
  const unitEnv = /^Environment="HIVE_V2_DATA_DIR=((?:[^"\\]|\\.)*)"/m.exec(contents);
  if (unitEnv) return unitUnescape(unitEnv[1] ?? "");
  const plistArg = /<string>--data-dir<\/string>\s*<string>([^<]*)<\/string>/.exec(contents);
  if (plistArg) return xmlUnescape(plistArg[1] ?? "");
  const plistEnv = /<key>HIVE_V2_DATA_DIR<\/key>\s*<string>([^<]*)<\/string>/.exec(contents);
  if (plistEnv) return xmlUnescape(plistEnv[1] ?? "");
  return null;
}

function unitExecTokens(line: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < line.length) {
    while (i < line.length && /\s/.test(line[i]!)) i += 1;
    if (i >= line.length) break;
    let token = "";
    const quote = line[i] === '"' || line[i] === "'" ? line[i] : null;
    if (quote) {
      i += 1;
      while (i < line.length && line[i] !== quote) {
        if (line[i] === "\\" && i + 1 < line.length) { token += line[i + 1]; i += 2; continue; }
        token += line[i]; i += 1;
      }
      i += 1;
    } else {
      while (i < line.length && !/\s/.test(line[i]!)) { token += line[i]; i += 1; }
    }
    tokens.push(token);
  }
  return tokens;
}

export function serviceFileExecArgs(contents: string): string[] | null {
  const exec = /^ExecStart=[-@+!:]*(.*)$/m.exec(contents);
  if (exec) return unitExecTokens(exec[1] ?? "");
  const plist = /<key>ProgramArguments<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(contents);
  if (plist) return [...(plist[1] ?? "").matchAll(/<string>([^<]*)<\/string>/g)].map((match) => xmlUnescape(match[1] ?? ""));
  return null;
}

export function explicitServiceEntry(contents: string, launcherName: string): { interpreter: string; entry: string; runtimeDir: string } | null {
  const args = serviceFileExecArgs(contents);
  if (!args || args.length < 2) return null;
  const [interpreter, entry] = args as [string, string];
  if (interpreter.split(/[\\/]/).at(-1) === launcherName) return null;
  const match = /^(.*)[\\/]dist[\\/]cli\.js$/.exec(entry);
  if (!match || !match[1]) return null;
  return { interpreter, entry, runtimeDir: match[1] };
}

async function must(run: ExecRunner, cmd: string, args: string[]): Promise<ExecResult> {
  const res = await run(cmd, args);
  if (res.code !== 0) {
    throw new ServiceError(`${cmd} ${args.join(" ")} exited ${res.code}: ${res.stderr.trim() || res.stdout.trim()}`);
  }
  return res;
}

export interface LaunchdDeps {
  exec: ExecRunner;
  /** LaunchAgents directory (injected; default ~/Library/LaunchAgents at the call site). */
  agentsDir: string;
  uid: number;
  sleep?: (ms: number) => Promise<void>;
  stopSettleTimeoutMs?: number;
}

export class LaunchdServiceManager implements ServiceManager {
  readonly platform = "launchd" as const;
  readonly servicePath: string;
  private readonly spec: ServiceSpec;
  private readonly deps: LaunchdDeps;

  constructor(spec: ServiceSpec, deps: LaunchdDeps) {
    this.spec = spec;
    this.deps = deps;
    this.servicePath = join(deps.agentsDir, `${spec.label}.plist`);
  }

  renderServiceFile(): string {
    return renderLaunchdPlist(this.spec);
  }

  private get domainTarget(): string {
    return `gui/${this.deps.uid}`;
  }

  async install(): Promise<void> {
    mkdirSync(dirname(this.servicePath), { recursive: true });
    writeFileSync(this.servicePath, this.renderServiceFile());
  }

  async uninstall(): Promise<void> {
    await this.deps.exec("launchctl", ["bootout", `${this.domainTarget}/${this.spec.label}`]);
    rmSync(this.servicePath, { force: true });
  }

  async start(): Promise<void> {
    // bootstrap loads + starts (RunAtLoad); an already-loaded service errors,
    // so kickstart it instead for idempotent start semantics.
    const res = await this.deps.exec("launchctl", ["bootstrap", this.domainTarget, this.servicePath]);
    if (res.code !== 0) {
      await must(this.deps.exec, "launchctl", [
        "kickstart",
        `${this.domainTarget}/${this.spec.label}`,
      ]);
    }
  }

  async stop(): Promise<void> {
    const target = `${this.domainTarget}/${this.spec.label}`;
    const bootout = await this.deps.exec("launchctl", ["bootout", target]);
    if (bootout.code !== 0 && !(bootout.code === 3 && /no such process/i.test(`${bootout.stderr} ${bootout.stdout}`))) {
      throw new ServiceError(`launchctl bootout ${target} exited ${bootout.code}: ${bootout.stderr.trim() || bootout.stdout.trim()}`);
    }
    // bootout may return after requesting termination but before launchd has
    // actually removed the job. A deploy that bootstraps immediately can then
    // kick the dying job and report success, only for the pending bootout to
    // remove it moments later. Do not return until launchd confirms absence.
    const deadline = Date.now() + (this.deps.stopSettleTimeoutMs ?? 5000);
    const sleep = this.deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    for (;;) {
      const status = await this.deps.exec("launchctl", ["print", target]);
      if (status.code !== 0) return;
      if (Date.now() >= deadline) {
        throw new ServiceError(`launchctl bootout ${target} did not unload within the timeout`);
      }
      await sleep(25);
    }
  }

  async status(): Promise<ServiceStatus> {
    const res = await this.deps.exec("launchctl", ["print", `${this.domainTarget}/${this.spec.label}`]);
    if (res.code !== 0) {
      return { installed: false, running: false, detail: "not loaded in launchd" };
    }
    const running = /state = running/.test(res.stdout);
    return { installed: true, running, detail: running ? "launchd: state = running" : "launchd: loaded, not running" };
  }
}

export interface SystemdDeps {
  exec: ExecRunner;
  /** systemd user unit directory (injected; default ~/.config/systemd/user at the call site). */
  unitDir: string;
}

export class SystemdServiceManager implements ServiceManager {
  readonly platform = "systemd" as const;
  readonly servicePath: string;
  private readonly spec: ServiceSpec;
  private readonly deps: SystemdDeps;

  constructor(spec: ServiceSpec, deps: SystemdDeps) {
    this.spec = spec;
    this.deps = deps;
    this.servicePath = join(deps.unitDir, `${spec.label}.service`);
  }

  renderServiceFile(): string {
    return renderSystemdUnit(this.spec);
  }

  async install(): Promise<void> {
    mkdirSync(dirname(this.servicePath), { recursive: true });
    writeFileSync(this.servicePath, this.renderServiceFile());
    await must(this.deps.exec, "systemctl", ["--user", "daemon-reload"]);
  }

  async uninstall(): Promise<void> {
    await this.deps.exec("systemctl", ["--user", "disable", "--now", `${this.spec.label}.service`]);
    rmSync(this.servicePath, { force: true });
    await must(this.deps.exec, "systemctl", ["--user", "daemon-reload"]);
  }

  async start(): Promise<void> {
    await must(this.deps.exec, "systemctl", ["--user", "start", `${this.spec.label}.service`]);
  }

  async stop(): Promise<void> {
    await must(this.deps.exec, "systemctl", ["--user", "stop", `${this.spec.label}.service`]);
  }

  async status(): Promise<ServiceStatus> {
    const res = await this.deps.exec("systemctl", ["--user", "is-active", `${this.spec.label}.service`]);
    const state = res.stdout.trim() || res.stderr.trim();
    if (res.code === 0) return { installed: true, running: true, detail: `systemd: ${state}` };
    if (state === "inactive" || state === "failed") {
      return { installed: true, running: false, detail: `systemd: ${state}` };
    }
    return { installed: false, running: false, detail: `systemd: ${state || "unknown unit"}` };
  }
}

/** The restart the old daemon issues on `runtime.activate`: asynchronous on both platforms, so the answer leaves before the unit stops. */
export async function restartServiceUnit(platform: NodeJS.Platform, label: string, deps: { exec: ExecRunner; uid: number }): Promise<void> {
  if (platform === "darwin") { await must(deps.exec, "launchctl", ["kickstart", "-k", `gui/${deps.uid}/${label}`]); return; }
  if (platform === "linux") { await must(deps.exec, "systemctl", ["--user", "restart", "--no-block", `${label}.service`]); return; }
  throw new ServiceError(`unsupported platform for service management: ${platform}`);
}

export function createServiceManager(
  platform: NodeJS.Platform,
  spec: ServiceSpec,
  deps: { exec: ExecRunner; dir: string; uid: number },
): ServiceManager {
  if (platform === "darwin") {
    return new LaunchdServiceManager(spec, { exec: deps.exec, agentsDir: deps.dir, uid: deps.uid });
  }
  if (platform === "linux") {
    return new SystemdServiceManager(spec, { exec: deps.exec, unitDir: deps.dir });
  }
  throw new ServiceError(`unsupported platform for service management: ${platform}`);
}
