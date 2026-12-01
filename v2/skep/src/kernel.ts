import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { KernelExecution } from "./sender.ts";
import { WsClient } from "./ws.ts";

export const W1_PROTOCOL = "w1/1";
export const W1_PATH = "/w1";
export const ENDPOINT_FILE = "kernel.endpoint.json";
export const HELLO_DEADLINE_MS = 300;
export const OUTCOME_DEADLINE_MS = 125_000;
export const RECONNECT_MS = 2000;
export const RESUME_WAIT_MS = 3000;
export const HEARTBEAT_MS = 2000;
export const HEARTBEAT_DEADLINE_MS = 1500;
export const ANSWER_DEADLINE_MS = 15_000;
export const SILENT_HELLO_LIMIT = 3;

export interface KernelEndpoint {
  port: number;
  token: string;
  pid: number;
  instanceId: string;
}

type Frame = Record<string, unknown>;
export type Outcome = { ok: true; result: unknown } | { ok: false; code: string; error: string } | { unconfirmed: string } | { lost: string } | { held: string };

export function kernelHome(flag: string | undefined, env: Record<string, string | undefined> = process.env): string {
  return flag ?? env.APIARY_KERNEL_HOME ?? join(homedir(), ".apiary", "kernel");
}

export type EndpointRefusal = "missing" | "not_a_plain_file" | "not_yours" | "readable_by_others" | "malformed" | "not_running";

export function readEndpoint(home: string, alive: (pid: number) => boolean = processAlive, uid: number = process.getuid?.() ?? -1): KernelEndpoint | { refused: EndpointRefusal } {
  const path = join(home, ENDPOINT_FILE);
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    return { refused: (error as NodeJS.ErrnoException).code === "ELOOP" ? "not_a_plain_file" : "missing" };
  }
  let record: Partial<KernelEndpoint>;
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) return { refused: "not_a_plain_file" };
    if (stat.uid !== uid) return { refused: "not_yours" };
    if ((stat.mode & 0o077) !== 0) return { refused: "readable_by_others" };
    try {
      record = JSON.parse(readFileSync(fd, "utf8")) as Partial<KernelEndpoint>;
    } catch {
      return { refused: "malformed" };
    }
  } finally {
    closeSync(fd);
  }
  if (!Number.isInteger(record.port) || record.port! < 1 || record.port! > 65535 || typeof record.token !== "string" || !Number.isInteger(record.pid) || record.pid! <= 0 || typeof record.instanceId !== "string") return { refused: "malformed" };
  return alive(record.pid!) ? { port: record.port!, token: record.token, pid: record.pid!, instanceId: record.instanceId } : { refused: "not_running" };
}

export function endpointSignature(home: string): string | null {
  try {
    const stat = lstatSync(join(home, ENDPOINT_FILE));
    return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}`;
  } catch {
    return null;
  }
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function outcomeOf(frame: Frame): Outcome | null {
  if (frame.type !== "outcome") return null;
  if (frame.phase === "held") return { held: typeof frame.reason === "string" ? frame.reason : "held" };
  if (frame.phase !== "executed" && frame.phase !== "recorded") return null;
  if (frame.ok !== true && frame.ambiguous === true) return { unconfirmed: typeof frame.error === "string" ? frame.error : "Apiary could not say whether it happened" };
  if (frame.ok === true) {
    if (typeof frame.unconfirmed === "string") return { unconfirmed: frame.unconfirmed };
    return { ok: true, result: frame.result };
  }
  return { ok: false, code: typeof frame.code === "string" ? frame.code : "refused", error: typeof frame.error === "string" ? frame.error : "refused" };
}

interface Pending {
  key: string;
  message: string;
  settle: (outcome: Outcome) => void;
}

export class KernelLink implements KernelExecution {
  private client: WsClient | null = null;
  private ready = false;
  private stopped = false;
  private timer: NodeJS.Timeout | null = null;
  private resumeTimer: NodeJS.Timeout | null = null;
  private beat: NodeJS.Timeout | null = null;
  private awaitingPong: NodeJS.Timeout | null = null;
  private firstSettled!: () => void;
  readonly first: Promise<void> = new Promise((resolve) => {
    this.firstSettled = resolve;
  });
  refusal: EndpointRefusal | "no_hello" | "wrong_instance" | "unresponsive" | "silent" | null = null;
  private distrusted: string | null = null;
  private silentHellos = 0;
  private distrustReason: "wrong_instance" | "silent" = "wrong_instance";
  private silentSignature: string | null = null;
  private readonly pending = new Map<string, Pending>();
  private readonly home: string;
  private readonly onChange: () => void;

  private readonly answerDeadlineMs: number;

  constructor(home: string, onChange: () => void, answerDeadlineMs = ANSWER_DEADLINE_MS) {
    this.home = home;
    this.onChange = onChange;
    this.answerDeadlineMs = answerDeadlineMs;
  }

  get answering(): boolean {
    return this.ready;
  }

  start(): void {
    this.stopped = false;
    void this.connectSafely();
  }

  stop(): void {
    this.stopped = true;
    for (const timer of [this.timer, this.resumeTimer, this.beat, this.awaitingPong]) if (timer) clearTimeout(timer);
    this.client?.close();
    this.client = null;
    this.ready = false;
  }

  execute(key: string, type: string, payload: Record<string, unknown>): Promise<Outcome> {
    const message = JSON.stringify({ type: "execute", key, action: { type, payload } });
    return new Promise((resolve) => {
      let deadline: NodeJS.Timeout | null = null;
      const settle = (outcome: Outcome): void => {
        if (deadline) clearTimeout(deadline);
        this.pending.delete(key);
        resolve(outcome);
      };
      deadline = setTimeout(() => settle({ lost: `Apiary answers its heartbeat but did not answer this act within ${Math.round(this.answerDeadlineMs / 1000)} s` }), Math.min(this.answerDeadlineMs, OUTCOME_DEADLINE_MS));
      this.pending.set(key, { key, message, settle });
      if (this.ready) this.client?.sendText(message);
      else this.armResume();
    });
  }

  async takeBack(key: string): Promise<{ ok: true } | { ok: false; code: string; error: string } | { unavailable: string }> {
    if (!this.ready) return { unavailable: "Apiary is not answering" };
    const outcome = await this.execute(`skep-takeback-${key}`, "fleet.dropHeld", { key });
    if ("ok" in outcome) return outcome.ok ? { ok: true } : { ok: false, code: outcome.code, error: outcome.error };
    return { unavailable: "Apiary did not confirm whether it took the act back" };
  }

  private async connectSafely(): Promise<void> {
    try {
      await this.connect();
    } catch {
      this.firstSettled();
      this.lost();
    }
  }

  private schedule(): void {
    if (this.stopped || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.connectSafely();
    }, RECONNECT_MS);
    this.timer.unref();
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    const signature = endpointSignature(this.home);
    if (signature !== null && signature === this.distrusted) {
      this.refusal = this.distrustReason;
      this.firstSettled();
      return this.lost();
    }
    const endpoint = readEndpoint(this.home);
    if ("refused" in endpoint) {
      this.refusal = endpoint.refused;
      this.firstSettled();
      return this.lost();
    }
    let hello: (ok: boolean, instanceId: unknown) => void = () => undefined;
    const answered = new Promise<{ ok: boolean; instanceId: unknown }>((resolve) => {
      hello = (ok, instanceId) => resolve({ ok, instanceId });
    });
    const client: WsClient = new WsClient({
      text: (text) => {
        let frame: Frame;
        try {
          frame = JSON.parse(text) as Frame;
        } catch {
          return;
        }
        if (!this.ready) {
          hello(frame.type === "hello" && frame.ok === true, frame.instanceId);
          return;
        }
        this.onFrame(frame);
      },
      pong: () => {
        if (this.awaitingPong) clearTimeout(this.awaitingPong);
        this.awaitingPong = null;
      },
      close: () => {
        hello(false, null);
        if (this.client === client) this.lost();
      },
    });
    this.client = client;
    const opened = await client.open(endpoint.port, W1_PATH, HELLO_DEADLINE_MS);
    if (!opened) {
      this.refusal = "no_hello";
      this.firstSettled();
      if (this.client === client) this.lost();
      return;
    }
    client.sendText(JSON.stringify({ type: "hello", protocol: W1_PROTOCOL, token: endpoint.token }));
    const deadline = new Promise<{ ok: boolean; instanceId: unknown }>((resolve) => setTimeout(() => resolve({ ok: false, instanceId: null }), HELLO_DEADLINE_MS));
    const reply = await Promise.race([answered, deadline]);
    this.firstSettled();
    if (this.client !== client) return;
    if (!reply.ok || reply.instanceId !== endpoint.instanceId) {
      this.refusal = reply.ok ? "wrong_instance" : "no_hello";
      this.silentHellos = this.silentSignature === signature ? this.silentHellos + 1 : 1;
      this.silentSignature = signature;
      if (reply.ok || this.silentHellos >= SILENT_HELLO_LIMIT) {
        this.distrusted = signature;
        this.distrustReason = reply.ok ? "wrong_instance" : "silent";
        this.refusal = this.distrustReason;
      }
      client.close();
      return;
    }
    this.refusal = null;
    this.silentHellos = 0;
    this.ready = true;
    if (this.resumeTimer) clearTimeout(this.resumeTimer);
    this.resumeTimer = null;
    for (const pending of this.pending.values()) client.sendText(pending.message);
    this.heartbeat(client);
    this.onChange();
  }

  private heartbeat(client: WsClient): void {
    if (this.beat) clearTimeout(this.beat);
    this.beat = setTimeout(() => {
      if (this.client !== client || !this.ready) return;
      client.ping(Buffer.from(String(Date.now())));
      this.awaitingPong = setTimeout(() => {
        if (this.client !== client) return;
        this.refusal = "unresponsive";
        client.close();
      }, HEARTBEAT_DEADLINE_MS);
      this.heartbeat(client);
    }, HEARTBEAT_MS);
    this.beat.unref();
  }

  private onFrame(frame: Frame): void {
    const parts = frame.type === "batch" ? [...((frame.outcomes as Frame[] | undefined) ?? [])] : [frame];
    for (const part of parts) {
      const outcome = outcomeOf(part);
      if (!outcome || typeof part.key !== "string") continue;
      this.pending.get(part.key)?.settle(outcome);
    }
  }

  private armResume(): void {
    if (this.pending.size === 0 || this.resumeTimer) return;
    this.resumeTimer = setTimeout(() => {
      this.resumeTimer = null;
      if (this.ready) return;
      for (const pending of [...this.pending.values()]) pending.settle({ lost: this.refusal === "unresponsive" ? "Apiary stopped responding before it confirmed" : "Apiary stopped answering before it confirmed" });
    }, RESUME_WAIT_MS);
  }

  private lost(): void {
    const was = this.ready;
    this.ready = false;
    this.client = null;
    if (this.beat) clearTimeout(this.beat);
    if (this.awaitingPong) clearTimeout(this.awaitingPong);
    this.beat = null;
    this.awaitingPong = null;
    this.armResume();
    if (was) this.onChange();
    this.schedule();
  }
}
