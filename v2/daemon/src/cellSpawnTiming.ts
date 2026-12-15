/**
 * Cell spawn-time spans (2026-12-15). Assembles one span per Cell
 * provisioning from clock marks collected on the spawn path:
 *
 *   spawn RPC received → command enqueued → driver start → Cell provisioned
 *   → runner launched → harness booted → first agent output
 *
 * Collection is clock reads plus Map writes only: no store reads, no IO and
 * no syscalls on the spawn path. A span is finished (first output, exit, or
 * readiness without a prompt) and handed to `write`, which the daemon defers
 * off the event-loop turn into the separate telemetry database — never the
 * core store.
 *
 * Phases are consecutive intervals between marks, so they add up exactly:
 *   spawnCall + queueWait + provision + envHooks + agentBoot = ready
 *   ready + firstOutput = total
 * and the provisioning subphases plus `provisionOther` add up to `provision`.
 */
import { statfsSync } from "node:fs";
import { arch, availableParallelism, platform, totalmem } from "node:os";
import type { DriverObservation } from "../../harness/src/driver.ts";
import { copyKindOf, fileBucketOf, type ProvisionTiming, type SpawnMark } from "../../core/src/spawnTiming.ts";
import type { CellSpawnMachine, CellSpawnSpanMs, CellSpawnSpanOutcome } from "./protocol.ts";

/** A prompt-less spawn's later output is a mail turn, not spawn latency. */
export const FIRST_OUTPUT_WINDOW_MS = 10 * 60_000;
const MAX_PENDING = 256;

interface SpawnCall {
  callAt: number;
  enqueuedAt: number;
  cellPlan: number | null;
  prompted: boolean;
}

interface Pending {
  beeId: string;
  generation: number;
  call: SpawnCall | null;
  startAt: number;
  provisionedAt: number | null;
  launchedAt: number | null;
  bootedAt: number | null;
  provision: ProvisionTiming | null;
  files: number | null;
}

export interface FinishedCellSpawn {
  beeId: string;
  generation: number;
  at: number;
  outcome: CellSpawnSpanOutcome;
  poolHit: boolean;
  copyKind: "cow" | "cold" | null;
  copyMode: ProvisionTiming["copyMode"];
  gitImage: ProvisionTiming["gitImage"];
  fileCount: number | null;
  fileBucket: ReturnType<typeof fileBucketOf>;
  ms: CellSpawnSpanMs;
}

const key = (beeId: string, generation: number): string => `${beeId}:g${generation}`;
const round = (ms: number | null): number | null => (ms == null || !Number.isFinite(ms) ? null : Math.max(0, Math.round(ms)));
const span = (from: number | null | undefined, to: number | null | undefined): number | null =>
  from == null || to == null ? null : to - from;

export class CellSpawnTimings {
  private readonly calls = new WeakMap<object, number>();
  private readonly spawned = new Map<string, SpawnCall>();
  private readonly pending = new Map<string, Pending>();

  private readonly write: (span: FinishedCellSpawn) => void;

  constructor(write: (span: FinishedCellSpawn) => void) {
    this.write = write;
  }

  /** The spawn RPC arrived: remember when, against its params object. */
  called(params: object, at: number): void {
    this.calls.set(params, at);
  }

  /**
   * The params object reached the shared spawn path, possibly rebuilt by normalization. Keep the
   * RPC arrival mark; spawns that skipped the plain RPC wrapper (fenced, internal) arrive at `at`.
   */
  carry(from: object, to: object, at: number): void {
    if (!this.calls.has(to)) this.calls.set(to, this.calls.get(from) ?? at);
  }

  /** The spawn command was enqueued for a Cell bee. */
  enqueued(params: object, beeId: string, at: number, cellPlan: number | null, prompted: boolean): void {
    const callAt = this.calls.get(params) ?? at;
    this.spawned.set(beeId, { callAt, enqueuedAt: at, cellPlan, prompted });
    if (this.spawned.size > MAX_PENDING) this.spawned.delete(this.spawned.keys().next().value as string);
  }

  /** The driver started preparing a Cell runtime: provisioning begins. */
  started(beeId: string, generation: number, at: number): void {
    const call = this.spawned.get(beeId) ?? null;
    this.spawned.delete(beeId);
    this.pending.set(key(beeId, generation), {
      beeId, generation, call, startAt: at,
      provisionedAt: null, launchedAt: null, bootedAt: null, provision: null, files: null,
    });
    this.bound(at);
  }

  /** A driver mark for a runtime it launched. */
  /** A runtime mark. Returns whether a span is open, so the driver can skip later marks for untracked runtimes. */
  mark(beeId: string, generation: number, mark: SpawnMark, at: number): boolean {
    const p = this.pending.get(key(beeId, generation));
    if (!p) return false;
    if (mark === "launched") {
      if (p.provision == null) {
        this.pending.delete(key(beeId, generation));
        return false;
      }
      p.launchedAt = at;
      return true;
    }
    if (mark === "booted") {
      if (p.bootedAt != null) return true;
      p.bootedAt = at;
      if (p.call?.prompted === false) this.finish(p, "ready", null);
      return p.call?.prompted !== false;
    }
    if (p.bootedAt == null) return true;
    this.finish(p, at - p.bootedAt <= FIRST_OUTPUT_WINDOW_MS ? "output" : "ready", at);
    return false;
  }

  /** The provisioning worker's result arrived; a replay provisioned nothing and is not a span. */
  provisioned(beeId: string, generation: number, timing: ProvisionTiming, at: number): void {
    const k = key(beeId, generation);
    const p = this.pending.get(k);
    if (!p) return;
    if (timing.replayed) {
      this.pending.delete(k);
      return;
    }
    p.provision = timing;
    p.provisionedAt = at;
  }

  files(beeId: string, generation: number, files: number | null): void {
    const p = this.pending.get(key(beeId, generation));
    if (p) p.files = files;
  }

  observed(event: DriverObservation): void {
    if (event.kind !== "exited") return;
    const p = this.pending.get(key(event.beeId, event.generation));
    if (p) this.finish(p, p.bootedAt == null ? "failed" : "ready", null);
  }

  pendingCount(): number {
    return this.pending.size;
  }

  /** Lazily settle spans whose output window has passed, and cap the map. */
  private bound(now: number): void {
    for (const p of this.pending.values()) {
      if (p.bootedAt != null && now - p.bootedAt > FIRST_OUTPUT_WINDOW_MS) this.finish(p, "ready", null);
    }
    while (this.pending.size > MAX_PENDING) {
      const oldest = this.pending.values().next().value as Pending;
      this.finish(oldest, oldest.bootedAt == null ? "failed" : "ready", null);
    }
  }

  private finish(p: Pending, outcome: CellSpawnSpanOutcome, outputAt: number | null): void {
    this.pending.delete(key(p.beeId, p.generation));
    const t = p.provision;
    const provision = span(p.startAt, p.provisionedAt);
    const sub = t ? [t.ms.poolClaim, t.ms.gitImage, t.ms.packCopy, t.ms.hygiene, t.ms.checkout, t.ms.warm, t.ms.restore] : [];
    const subSum = sub.reduce<number>((sum, ms) => sum + (ms ?? 0), 0);
    const base = p.call?.callAt ?? p.startAt;
    const ready = outcome === "failed" ? null : span(base, p.bootedAt);
    const firstOutput = outcome === "output" ? span(p.bootedAt, outputAt) : null;
    const ms: CellSpawnSpanMs = {
      spawnCall: round(p.call ? p.call.enqueuedAt - p.call.callAt : null),
      cellPlan: round(p.call?.cellPlan ?? null),
      queueWait: round(p.call ? p.startAt - p.call.enqueuedAt : null),
      provision: round(provision),
      poolClaim: round(t?.ms.poolClaim ?? null),
      gitImage: round(t?.ms.gitImage ?? null),
      packCopy: round(t?.ms.packCopy ?? null),
      hygiene: round(t?.ms.hygiene ?? null),
      checkout: round(t?.ms.checkout ?? null),
      warm: round(t?.ms.warm ?? null),
      restore: round(t?.ms.restore ?? null),
      provisionOther: round(provision == null ? null : provision - subSum),
      envHooks: round(span(p.provisionedAt, p.launchedAt)),
      agentBoot: round(span(p.launchedAt, p.bootedAt)),
      firstOutput: round(firstOutput),
      ready: round(ready),
      total: round(ready != null && firstOutput != null ? span(base, outputAt) : null),
    };
    this.write({
      beeId: p.beeId,
      generation: p.generation,
      at: Math.round(base),
      outcome,
      poolHit: t?.poolHit ?? false,
      copyKind: copyKindOf(t?.copyMode ?? null),
      copyMode: t?.copyMode ?? null,
      gitImage: t?.gitImage ?? "off",
      fileCount: p.files,
      fileBucket: fileBucketOf(p.files),
      ms,
    });
  }
}

const LINUX_FS: Record<number, string> = {
  0xef53: "ext4",
  0x9123683e: "btrfs",
  0x58465342: "xfs",
  0x2fc12fc1: "zfs",
  0x01021994: "tmpfs",
  0x794c7630: "overlay",
};
const DARWIN_FS: Record<number, string> = { 26: "apfs", 17: "hfs" };

/** The filesystem holding `path`, by statfs type; null when unknown. */
export function filesystemOf(path: string, os: NodeJS.Platform = platform(), statfs: (path: string) => { type: number } = statfsSync): string | null {
  let type: number;
  try {
    type = Number(statfs(path).type);
  } catch {
    return null;
  }
  const known = os === "darwin" ? DARWIN_FS[type] : os === "linux" ? LINUX_FS[type] : undefined;
  return known ?? (Number.isFinite(type) ? `type_${type.toString(16)}` : null);
}

export function cellSpawnMachine(cellsRoot: string, nodeKind: CellSpawnMachine["nodeKind"]): CellSpawnMachine {
  return {
    os: platform(),
    arch: arch(),
    fs: filesystemOf(cellsRoot),
    cpus: availableParallelism(),
    memoryGb: Math.round(totalmem() / 1024 ** 3),
    nodeKind,
  };
}
