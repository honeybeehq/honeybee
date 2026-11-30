import { DaemonBusyError, DaemonDownError, HandoverStalledError, RpcClient, type ConnectOptions } from "../../cli/src/client.ts";
import { PROTOCOL, RpcError, type RpcVerb, type SnapshotResult, type WatchFrame } from "../../daemon/src/protocol.ts";
import type { AuditRow } from "../../core/src/types.ts";

export type LinkState =
  | { kind: "connecting" }
  | { kind: "live" }
  | { kind: "restarting"; reason: string }
  | { kind: "down"; reason: string }
  | { kind: "mismatch"; offered: string; ours: string };

export interface HivedClient {
  boot: unknown;
  onEvent: ((frame: WatchFrame) => void) | null;
  onClose: (() => void) | null;
  request<T = unknown>(verb: RpcVerb, params?: Record<string, unknown>, timeoutMs?: number): Promise<T>;
  close(): void;
}

export type Connect = (socketPath: string, options: ConnectOptions) => Promise<HivedClient>;

export interface LinkTarget {
  socketPath: string;
  dataDir: string;
  caller?: ConnectOptions["caller"];
}

export interface LinkListener {
  snapshot(snapshot: SnapshotResult): void;
  events(rows: AuditRow[]): void;
  state(state: LinkState): void;
}

export class LinkUnavailableError extends Error {
  readonly code = "hived_unavailable";
  readonly state: LinkState;
  constructor(state: LinkState) {
    super(stateLine(state) ?? "Honeybee is not answering");
    this.state = state;
    this.name = "LinkUnavailableError";
  }
}

export function deltaVerdict(appliedSeq: number | null, frame: WatchFrame): "apply" | "skip" | "resync" {
  if (frame.type === "gap" || appliedSeq === null) return "resync";
  if (frame.baseSeq === appliedSeq) return "apply";
  if (frame.seq <= appliedSeq) return "skip";
  return "resync";
}

export const MISMATCH_RETRY_MS = 5000;

export function retryDelay(attempt: number): number {
  return Math.min(2000, 100 * 2 ** Math.max(0, attempt));
}

export function stateLine(state: LinkState): string | null {
  switch (state.kind) {
    case "live":
      return null;
    case "connecting":
      return "Connecting to Honeybee…";
    case "restarting":
      return "Honeybee is restarting. Your text is kept; send again when it answers.";
    case "down":
      return `Honeybee is not answering (${state.reason}).`;
    case "mismatch":
      return `Honeybee speaks ${state.offered}; this client speaks ${state.ours}.`;
  }
}

export function classify(error: unknown): LinkState {
  if (error instanceof RpcError && error.code === "protocol_mismatch") {
    const offered = /server offered "?([^"]+)"?/.exec(error.message)?.[1] ?? "another protocol";
    return { kind: "mismatch", offered, ours: PROTOCOL };
  }
  if (error instanceof DaemonBusyError || (error instanceof RpcError && error.code === "daemon_starting")) return { kind: "restarting", reason: "starting" };
  if (error instanceof HandoverStalledError) return { kind: "down", reason: "a runtime handover stalled" };
  if (error instanceof DaemonDownError) return { kind: "down", reason: error.reason };
  return { kind: "down", reason: error instanceof Error ? error.message : String(error) };
}

const rpcConnect: Connect = (socketPath, options) => RpcClient.connect(socketPath, 3000, undefined, options);

export class HivedLink {
  private client: HivedClient | null = null;
  private appliedSeq: number | null = null;
  private attempt = 0;
  private stopped = false;
  private timer: NodeJS.Timeout | null = null;
  private resyncing = false;
  current: LinkState = { kind: "connecting" };

  private readonly target: LinkTarget;
  private readonly listener: LinkListener;
  private readonly connect: Connect;
  private readonly schedule: (fn: () => void, ms: number) => NodeJS.Timeout;

  constructor(target: LinkTarget, listener: LinkListener, connect: Connect = rpcConnect, schedule: (fn: () => void, ms: number) => NodeJS.Timeout = (fn, ms) => setTimeout(fn, ms)) {
    this.target = target;
    this.listener = listener;
    this.connect = connect;
    this.schedule = schedule;
  }

  start(): void {
    this.stopped = false;
    void this.open();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const client = this.client;
    this.client = null;
    if (client) {
      client.onClose = null;
      client.close();
    }
  }

  get live(): boolean {
    return this.current.kind === "live" && this.client !== null;
  }

  async request<T>(verb: RpcVerb, params: Record<string, unknown> = {}, timeoutMs = 10_000): Promise<T> {
    const client = this.client;
    if (!client || this.current.kind !== "live") throw new LinkUnavailableError(this.current);
    try {
      return await client.request<T>(verb, params, timeoutMs);
    } catch (error) {
      if (error instanceof RpcError && error.code === "daemon_starting") this.lost(classify(error));
      throw error;
    }
  }

  private setState(state: LinkState): void {
    this.current = state;
    this.listener.state(state);
  }

  private async open(): Promise<void> {
    if (this.stopped) return;
    let client: HivedClient;
    try {
      client = await this.connect(this.target.socketPath, { dataDir: this.target.dataDir, ...(this.target.caller ? { caller: this.target.caller } : {}) });
    } catch (error) {
      this.retry(classify(error));
      return;
    }
    if (this.stopped) {
      client.close();
      return;
    }
    if (client.boot) {
      client.close();
      this.retry({ kind: "restarting", reason: "starting" });
      return;
    }
    this.client = client;
    client.onEvent = (frame) => this.onFrame(frame);
    client.onClose = () => {
      if (this.client !== client) return;
      this.lost({ kind: "restarting", reason: "connection closed" });
    };
    try {
      const snapshot = await client.request<SnapshotResult>("watch", { lifecycle: "active" });
      this.appliedSeq = snapshot.seq;
      this.attempt = 0;
      this.setState({ kind: "live" });
      this.listener.snapshot(snapshot);
    } catch (error) {
      this.lost(classify(error));
    }
  }

  private lost(state: LinkState): void {
    const client = this.client;
    this.client = null;
    this.appliedSeq = null;
    if (client) {
      client.onClose = null;
      client.onEvent = null;
      client.close();
    }
    this.retry(state);
  }

  private retry(state: LinkState): void {
    this.setState(state);
    if (this.stopped) return;
    const delay = state.kind === "mismatch" ? MISMATCH_RETRY_MS : retryDelay(this.attempt);
    this.attempt += 1;
    this.timer = this.schedule(() => {
      this.timer = null;
      void this.open();
    }, delay);
  }

  private onFrame(frame: WatchFrame): void {
    const verdict = deltaVerdict(this.appliedSeq, frame);
    if (verdict === "skip") return;
    if (verdict === "apply" && frame.type === "delta") {
      this.appliedSeq = frame.seq;
      this.listener.events(frame.events);
      return;
    }
    void this.resync();
  }

  private async resync(): Promise<void> {
    if (this.resyncing || !this.client) return;
    this.resyncing = true;
    try {
      const snapshot = await this.client.request<SnapshotResult>("snapshot", { lifecycle: "active" });
      this.appliedSeq = snapshot.seq;
      this.listener.snapshot(snapshot);
    } catch (error) {
      this.lost(classify(error));
    } finally {
      this.resyncing = false;
    }
  }
}
