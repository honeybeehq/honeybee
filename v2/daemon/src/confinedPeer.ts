import { createHash } from "node:crypto";
import { accessSync, closeSync, constants, openSync, readFileSync, readlinkSync, readdirSync, realpathSync, statSync } from "node:fs";
import { type } from "node:os";
import { join } from "node:path";
import type { LocalPeer } from "./peerCredentials.ts";
import { RpcError } from "./protocol.ts";
import type { RpcConn } from "./rpc.ts";

export type Confinement = "confined" | "unconfined" | "unknown";
export interface PeerOwner { beeId: string; generation: number; substrate: string | null }
export type PeerLineage = {kind: "bee"; owner: PeerOwner} | {kind: "none"} | {kind: "refused"; error: unknown};
export interface PeerClass { namespace: "same" | "different" | "unavailable" | "unread"; lineage: PeerLineage }
export interface ProcReader {
  open(pid: number): number;
  birth(fd: number): string;
  userns(fd: number): string;
  selfUserns(): string;
  children?(fd: number, pid: number): number[];
  name?(fd: number): string;
  close(fd: number): void;
}
export const procReader: ProcReader = {
  open: pid => openSync(`/proc/${pid}`, constants.O_RDONLY | constants.O_DIRECTORY),
  birth: fd => {
    const stat = readFileSync(`/proc/self/fd/${fd}/stat`, "utf8");
    const birth = stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19];
    if (!birth || !/^\d+$/.test(birth)) throw new Error("Process birth unavailable");
    return `linux:${birth}`;
  },
  userns: fd => readlinkSync(`/proc/self/fd/${fd}/ns/user`),
  selfUserns: () => readlinkSync("/proc/self/ns/user"),
  children: fd => readdirSync(`/proc/self/fd/${fd}/task`).flatMap(tid => readFileSync(`/proc/self/fd/${fd}/task/${tid}/children`, "utf8").trim().split(/\s+/).filter(Boolean).map(Number)),
  name: fd => {
    const stat = readFileSync(`/proc/self/fd/${fd}/stat`, "utf8");
    return stat.slice(stat.indexOf("(") + 1, stat.lastIndexOf(")"));
  },
  close: closeSync,
};
export function peerUserNamespace(peer: LocalPeer | undefined, proc: ProcReader = procReader): "same" | "different" | "unavailable" {
  if (!peer?.processBirth) return "unavailable";
  let fd: number | undefined;
  try {
    fd = proc.open(peer.pid);
    if (proc.birth(fd) !== peer.processBirth) return "unavailable";
    const different = proc.userns(fd) !== proc.selfUserns();
    if (proc.birth(fd) !== peer.processBirth) return "unavailable";
    return different ? "different" : "same";
  } catch { return "unavailable"; }
  finally { if (fd !== undefined) proc.close(fd); }
}
export function runtimeUserNamespace(pid: number, proc: ProcReader = procReader, seen = new Set<number>()): RuntimeNamespace {
  if (seen.size >= 64 || seen.has(pid)) return "unavailable";
  seen.add(pid);
  let fd: number | undefined;
  try {
    const opened = fd = proc.open(pid);
    const birth = proc.birth(opened);
    if (proc.userns(opened) !== proc.selfUserns()) return proc.birth(opened) === birth ? "different" : "unavailable";
    return descendantNamespace(pid, opened, birth, proc, seen, () => SANDBOX_WRAPPERS.has(proc.name?.(opened) ?? "") ? "pending" : "same");
  } catch { return "unavailable"; }
  finally { if (fd !== undefined) proc.close(fd); }
}
export function runnerHostUserNamespace(pid: number, proc: ProcReader = procReader): RuntimeNamespace {
  let fd: number | undefined;
  try {
    fd = proc.open(pid);
    if (proc.userns(fd) !== proc.selfUserns()) return "unavailable";
    return descendantNamespace(pid, fd, proc.birth(fd), proc, new Set([pid]), () => "pending");
  } catch { return "unavailable"; }
  finally { if (fd !== undefined) proc.close(fd); }
}
function descendantNamespace(pid: number, fd: number, birth: string, proc: ProcReader, seen: Set<number>, leaf: () => RuntimeNamespace): RuntimeNamespace {
  const children = proc.children?.(fd, pid) ?? [];
  const result = children.length ? children.map(child => runtimeUserNamespace(child, proc, seen)) : [leaf()];
  if (proc.birth(fd) !== birth || result.includes("unavailable")) return "unavailable";
  if (result.every(value => value === "different")) return "different";
  return result.includes("same") ? "same" : "pending";
}
const SANDBOX_WRAPPERS = new Set(["bwrap"]);
export type RuntimeNamespace = "same" | "different" | "pending" | "unavailable";
export const CELL_NAMESPACE_REPROBE_MS: readonly number[] = [50, 150, 400, 1000, 2500, 5000, 10000, 30000];
type Timer = ReturnType<typeof setTimeout>;
interface CellNamespaceEntry { pid: number | null; namespace: RuntimeNamespace; attempt: number; timer: Timer | null }
export interface CellNamespaceWatchOptions {
  probe(pid: number, runnerHost: boolean): RuntimeNamespace;
  resolvePid(beeId: string): number | null;
  live(beeId: string): boolean;
  changed(): void;
  log(line: string): void;
  reprobeMs?: readonly number[];
  setTimer?(run: () => void, delayMs: number): Timer;
  clearTimer?(timer: Timer): void;
}
export class CellNamespaceWatch {
  private readonly entries = new Map<string, CellNamespaceEntry>();
  private readonly retained = new Set<string>();
  private readonly options: CellNamespaceWatchOptions;
  constructor(options: CellNamespaceWatchOptions) { this.options = options; }
  get size(): number { return this.entries.size; }
  has(beeId: string): boolean { return this.entries.has(beeId); }
  namespace(beeId: string): RuntimeNamespace | undefined { return this.entries.get(beeId)?.namespace; }
  retainedUnisolated(): number { return this.retained.size; }
  unisolated(): boolean {
    if (this.retained.size > 0) return true;
    for (const entry of this.entries.values()) if (entry.namespace !== "different") return true;
    return false;
  }
  observe(beeId: string, pid: number | null): void {
    const replaced = this.entries.get(beeId);
    this.cancel(replaced);
    if (replaced) this.retainUnisolated(beeId, replaced);
    const entry: CellNamespaceEntry = {pid, namespace: "unavailable", attempt: 0, timer: null};
    this.entries.set(beeId, entry);
    this.probe(beeId, entry);
  }
  forget(beeId: string): void {
    const entry = this.entries.get(beeId);
    if (!entry) return;
    this.cancel(entry);
    this.entries.delete(beeId);
    this.options.log(`security.confinement cell_userns_released bee=${beeId} namespace=${entry.namespace}`);
    this.options.changed();
  }
  ended(beeId: string): void {
    const entry = this.entries.get(beeId);
    if (!entry) return;
    this.retainUnisolated(beeId, entry);
    this.forget(beeId);
  }
  prune(): void {
    for (const beeId of [...this.entries.keys()]) if (!this.live(beeId)) this.ended(beeId);
  }
  dispose(): void {
    for (const entry of this.entries.values()) this.cancel(entry);
    this.entries.clear();
  }
  private probe(beeId: string, entry: CellNamespaceEntry): void {
    const previous = entry.attempt === 0 ? null : entry.namespace;
    let pid: number | null = entry.pid;
    try { pid ??= this.options.resolvePid(beeId); } catch { pid = null; }
    entry.namespace = pid ? this.options.probe(pid, entry.pid === null) : "unavailable";
    const delay = entry.namespace === "different" ? undefined : (this.options.reprobeMs ?? CELL_NAMESPACE_REPROBE_MS)[entry.attempt];
    if (delay !== undefined) entry.timer = (this.options.setTimer ?? unrefTimer)(() => this.reprobe(beeId, entry), delay);
    if (entry.namespace !== previous) this.options.log(`security.confinement cell_userns bee=${beeId} pid=${pid ?? "-"} namespace=${entry.namespace} attempt=${entry.attempt}${delay === undefined ? "" : ` reprobe_ms=${delay}`}`);
    else if (delay === undefined) this.options.log(`security.confinement cell_userns_settled bee=${beeId} pid=${pid ?? "-"} namespace=${entry.namespace} attempt=${entry.attempt}`);
    this.options.changed();
  }
  private retainUnisolated(beeId: string, entry: CellNamespaceEntry): void {
    if (entry.namespace !== "same") return;
    const key = `${beeId}:${entry.pid ?? "-"}`;
    if (this.retained.has(key)) return;
    this.retained.add(key);
    this.options.log(`security.confinement cell_userns_unisolated_retained bee=${beeId} pid=${entry.pid ?? "-"}`);
  }
  private reprobe(beeId: string, entry: CellNamespaceEntry): void {
    entry.timer = null;
    if (this.entries.get(beeId) !== entry) return;
    try {
      if (!this.live(beeId)) { this.ended(beeId); return; }
      entry.attempt += 1;
      this.probe(beeId, entry);
    } catch { this.options.log(`security.confinement cell_userns_reprobe_failed bee=${beeId}`); }
  }
  private live(beeId: string): boolean {
    try { return this.options.live(beeId); } catch { return true; }
  }
  private cancel(entry: CellNamespaceEntry | undefined): void {
    if (!entry?.timer) return;
    (this.options.clearTimer ?? clearTimeout)(entry.timer);
    entry.timer = null;
  }
}
function unrefTimer(run: () => void, delayMs: number): Timer {
  const timer = setTimeout(run, delayMs);
  timer.unref();
  return timer;
}
function kernel(platform: string | undefined): string { return platform ?? (type() === "Linux" ? "linux" : type()); }
export function classifyPeer(peer: LocalPeer, options: {platform?: string; proc?: ProcReader; owner: () => PeerOwner | null}): PeerClass {
  const namespace = kernel(options.platform) === "linux" ? peerUserNamespace(peer, options.proc) : "unread";
  let lineage: PeerLineage;
  try {
    const owner = options.owner();
    lineage = owner ? {kind: "bee", owner} : {kind: "none"};
  } catch (error) { lineage = {kind: "refused", error}; }
  return {namespace, lineage};
}
export function peerClassSettled(peerClass: PeerClass): boolean {
  return peerClass.namespace !== "unavailable" && peerClass.lineage.kind !== "refused";
}
export function peerOwner(conn: Pick<RpcConn, "peerClass">): PeerOwner | null {
  const peerClass = conn.peerClass?.() ?? null;
  if (!peerClass) return null;
  if (peerClass.lineage.kind === "refused") throw peerClass.lineage.error;
  return peerClass.lineage.kind === "bee" ? peerClass.lineage.owner : null;
}
export function peerConfinement(peerClass: () => PeerClass | null, options: {platform?: string; strict?: boolean; registered?: boolean} = {}): Confinement {
  if (kernel(options.platform) !== "linux") return "unknown";
  const classified = peerClass();
  if (!classified || classified.namespace !== "same" || classified.lineage.kind === "refused") return "confined";
  const substrate = classified.lineage.kind === "bee" ? classified.lineage.owner.substrate : null;
  if (substrate === "cell") return "confined";
  return options.strict && !options.registered && substrate === null ? "confined" : "unconfined";
}
export function strictConfinementReasons(setuid: boolean, namespace?: "same" | "different" | "unavailable"): string[] {
  return [...(setuid ? ["setuid_bwrap"] : []), ...(namespace !== undefined && namespace !== "different" ? ["cell_userns_unisolated"] : [])];
}
export function bwrapMode(searchPath = process.env.PATH ?? ""): {path: string | null; setuid: boolean} {
  for (const directory of searchPath.split(":")) {
    try {
      const path = realpathSync(join(directory, "bwrap"));
      accessSync(path, constants.X_OK);
      const stat = statSync(path);
      if (stat.isFile()) return {path, setuid: (stat.mode & 0o4000) !== 0};
    } catch {}
  }
  return {path: null, setuid: false};
}
export function assertConfinedVerb(verb: string, confinement: Confinement): void {
  if (confinement === "confined" && (verb.startsWith("account.credentials.") || verb === "account.lease.export" || verb === "account.lease.grant" || verb === "account.lease.batch" || verb === "account.import" || verb === "gateway.register" || verb === "skills.install" || verb === "runtime.install" || verb === "runtime.prune" || verb === "runtime.activate" || verb === "runtime.probe" || verb === "rpc.localTrust.challenge" || verb === "rpc.localTrust.register")) {
    throw new RpcError("confined_peer_refused", "Confined callers cannot acquire service authority or access host credentials");
  }
}
export function assertConfinedSpawn(params: Record<string, unknown>, conn: Pick<RpcConn, "confinement" | "spawnServiceAuthority" | "ingress">): void {
  if (conn.confinement !== "confined" || conn.spawnServiceAuthority) return;
  const cell = params.cell as {sandbox?: unknown} | null | undefined;
  if (params.cwd !== undefined || params.node !== undefined || params.nodeId !== undefined || params.relay !== undefined || conn.ingress === "node_relay" || cell?.sandbox === false
    || (params.agent !== "inbox" && params.substrate !== "cell")) {
    throw new RpcError("confined_spawn_refused", "Confined callers may only spawn sandboxed local Cells without an explicit cwd");
  }
}


const CONFINED_FIELDS: Record<string, readonly string[]> = {
  view: ["beeId"], list: ["refs", "limit"],
  "question.ask": ["beeId", "text", "options", "id", "idempotencyKey"],
  "seal.create": ["beeId", "title", "body", "refs", "idempotencyKey"],
  send: ["beeId", "body", "sender", "urgency", "idempotencyKey"],
};
export class ConfinedAdmission {
  private readonly rates = new Map<string, {at: number; count: number}>();
  admit(verb: string, params: Record<string, unknown>, identity: {
    beeId: string; generation: number; parentId: string | null;
    canSend(id: string): boolean;
  }, now = Date.now()): Record<string, unknown> {
    const deny = (): never => { throw new RpcError("confined_peer_refused", "Confined caller operation refused"); };
    const fields = Object.hasOwn(CONFINED_FIELDS, verb) ? CONFINED_FIELDS[verb] : undefined;
    if (!fields || Object.keys(params).some(key => !fields.includes(key))) deny();
    const {beeId} = identity;
    if (verb === "send") {
      if (typeof params.beeId !== "string" || params.beeId !== identity.parentId || !identity.canSend(params.beeId)
        || params.sender !== undefined && params.sender !== beeId) deny();
    } else if (verb !== "list" && params.beeId !== undefined && params.beeId !== beeId) deny();
    if (Buffer.byteLength(JSON.stringify(params)) > 1048576) deny();
    for (const [key, limit] of [["body", 65536], ["text", 8192], ["title", 512], ["id", 128], ["idempotencyKey", 256]] as const) if (typeof params[key] === "string" && Buffer.byteLength(params[key]) > limit) deny();
    for (const [key, limit] of [["options", 256], ["refs", 1024]] as const) if (params[key] !== undefined && (!Array.isArray(params[key]) || params[key].length > 32 || params[key].some(value => typeof value !== "string" || Buffer.byteLength(value) > limit))) deny();
    const limit = verb === "send" ? 60 : verb === "question.ask" || verb === "seal.create" ? 12 : null;
    if (limit !== null) {
      for (const [key, value] of this.rates) if (now - value.at >= 60000) this.rates.delete(key);
      const key = JSON.stringify([beeId, verb]);
      const rate = this.rates.get(key) ?? {at: now, count: 0};
      if (++rate.count > limit) deny();
      this.rates.set(key, rate);
    }
    const admitted = {...params};
    if (verb === "send") { admitted.sender = beeId; if (admitted.urgency === "now") admitted.urgency = "next"; }
    else if (verb !== "list") admitted.beeId = beeId;
    if (typeof admitted.idempotencyKey === "string") admitted.idempotencyKey = `confined:${createHash("sha256").update(JSON.stringify([beeId, verb, admitted.idempotencyKey])).digest("hex")}`;
    return admitted;
  }
}
