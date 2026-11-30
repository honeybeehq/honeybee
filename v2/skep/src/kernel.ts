import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { KernelExecution } from "./sender.ts";

export const W1_PROTOCOL = "w1/1";
export const W1_PATH = "/w1";
export const ENDPOINT_FILE = "kernel.endpoint.json";
export const HELLO_DEADLINE_MS = 300;
export const OUTCOME_DEADLINE_MS = 125_000;
export const RECONNECT_MS = 2000;
export const RESUME_WAIT_MS = 3000;

export interface KernelEndpoint {
  port: number;
  token: string;
  pid: number;
}

type Frame = Record<string, unknown>;
export type Outcome = { ok: true; result: unknown } | { ok: false; code: string; error: string } | { unconfirmed: string } | { lost: string };

export function kernelHome(flag: string | undefined, env: Record<string, string | undefined> = process.env): string {
  return flag ?? env.APIARY_KERNEL_HOME ?? join(homedir(), ".apiary", "kernel");
}

export function readEndpoint(home: string, alive: (pid: number) => boolean = processAlive): KernelEndpoint | null {
  let record: Partial<KernelEndpoint>;
  try {
    record = JSON.parse(readFileSync(join(home, ENDPOINT_FILE), "utf8")) as Partial<KernelEndpoint>;
  } catch {
    return null;
  }
  if (!Number.isInteger(record.port) || record.port! < 1 || record.port! > 65535 || typeof record.token !== "string" || !Number.isInteger(record.pid) || record.pid! <= 0) return null;
  return alive(record.pid!) ? { port: record.port!, token: record.token, pid: record.pid! } : null;
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function outcomeOf(frame: Frame): Outcome | null {
  if (frame.type !== "outcome") return null;
  if (frame.phase === "held") return { unconfirmed: `held by Apiary (${String(frame.reason)})` };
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
  private socket: WebSocket | null = null;
  private ready = false;
  private stopped = false;
  private timer: NodeJS.Timeout | null = null;
  private resumeTimer: NodeJS.Timeout | null = null;
  private firstSettled!: () => void;
  readonly first: Promise<void> = new Promise((resolve) => {
    this.firstSettled = resolve;
  });
  private readonly pending = new Map<string, Pending>();
  private readonly home: string;
  private readonly onChange: () => void;

  constructor(home: string, onChange: () => void) {
    this.home = home;
    this.onChange = onChange;
  }

  get answering(): boolean {
    return this.ready;
  }

  start(): void {
    this.stopped = false;
    void this.connectSafely();
  }

  private async connectSafely(): Promise<void> {
    try {
      await this.connect();
    } catch {
      this.firstSettled();
      this.socket = null;
      this.lost();
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.socket?.close();
    this.socket = null;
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
      deadline = setTimeout(() => settle({ unconfirmed: "Apiary did not answer within two minutes" }), OUTCOME_DEADLINE_MS);
      this.pending.set(key, { key, message, settle });
      if (this.ready) this.socket?.send(message);
    });
  }

  dropPending(key: string): void {
    this.pending.delete(key);
  }

  hasPending(key: string): boolean {
    return this.pending.has(key);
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
    const endpoint = readEndpoint(this.home);
    if (!endpoint) {
      this.firstSettled();
      return this.lost();
    }
    const socket = new WebSocket(`ws://127.0.0.1:${endpoint.port}${W1_PATH}`);
    this.socket = socket;
    const opened = await new Promise<boolean>((resolve) => {
      const deadline = setTimeout(() => resolve(false), HELLO_DEADLINE_MS);
      socket.addEventListener("open", () => socket.send(JSON.stringify({ type: "hello", protocol: W1_PROTOCOL, token: endpoint.token })));
      socket.addEventListener("error", () => {
        clearTimeout(deadline);
        resolve(false);
      });
      socket.addEventListener("close", () => {
        clearTimeout(deadline);
        resolve(false);
      });
      socket.addEventListener("message", (event) => {
        let frame: Frame;
        try {
          frame = JSON.parse(String(event.data)) as Frame;
        } catch {
          return;
        }
        if (!this.ready) {
          clearTimeout(deadline);
          resolve(frame.type === "hello" && frame.ok === true);
          return;
        }
        this.onFrame(frame);
      });
    });
    if (this.socket !== socket) return;
    this.firstSettled();
    if (!opened) {
      socket.close();
      return this.lost();
    }
    this.ready = true;
    if (this.resumeTimer) clearTimeout(this.resumeTimer);
    this.resumeTimer = null;
    socket.addEventListener("close", () => {
      if (this.socket === socket) this.lost();
    });
    for (const pending of this.pending.values()) socket.send(pending.message);
    this.onChange();
  }

  private onFrame(frame: Frame): void {
    const parts = frame.type === "batch" ? [...((frame.outcomes as Frame[] | undefined) ?? [])] : [frame];
    for (const part of parts) {
      const outcome = outcomeOf(part);
      if (!outcome || typeof part.key !== "string") continue;
      this.pending.get(part.key)?.settle(outcome);
    }
  }

  private lost(): void {
    const was = this.ready;
    this.ready = false;
    this.socket = null;
    if (this.pending.size > 0 && !this.resumeTimer) {
      this.resumeTimer = setTimeout(() => {
        this.resumeTimer = null;
        if (this.ready) return;
        for (const pending of [...this.pending.values()]) pending.settle({ lost: "Apiary stopped answering before it confirmed" });
      }, RESUME_WAIT_MS);
    }
    if (was) this.onChange();
    this.schedule();
  }
}
