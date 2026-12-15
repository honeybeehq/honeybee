/**
 * `hive cell spawn-times`: median and p90 of the daemon's Cell spawn spans,
 * per phase, grouped by warm-pool hit and copy kind.
 */
import type { CellSpawnMachine, CellSpawnSpan, CellSpawnSpanMs } from "../../daemon/src/protocol.ts";

export const SPAWN_TIME_PHASES = [
  "spawnCall",
  "cellPlan",
  "queueWait",
  "provision",
  "poolClaim",
  "gitImage",
  "packCopy",
  "checkout",
  "provisionOther",
  "envHooks",
  "agentBoot",
  "firstOutput",
  "ready",
  "total",
] as const satisfies readonly (keyof CellSpawnSpanMs)[];

export type SpawnTimePhase = (typeof SPAWN_TIME_PHASES)[number];

export interface SpawnTimeStat {
  n: number;
  p50: number | null;
  p90: number | null;
}

export interface SpawnTimeGroup {
  group: string;
  spans: number;
  outcomes: Record<CellSpawnSpan["outcome"], number>;
  gitImage: Record<CellSpawnSpan["gitImage"], number>;
  files: SpawnTimeStat;
  phases: Record<SpawnTimePhase, SpawnTimeStat>;
}

const DURATION = /^(\d+)(ms|s|m|h|d)?$/;
const UNIT_MS: Record<string, number> = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 };

/** `7d`, `24h`, `30m`, `90s`, or plain milliseconds. */
export function parseSince(raw: string): number {
  const match = DURATION.exec(raw.trim());
  if (!match) throw new Error(`--since takes a duration like 7d, 24h or 30m, got '${raw}'`);
  return Number(match[1]) * UNIT_MS[match[2] ?? "ms"]!;
}

/** Nearest-rank percentile over sorted values. */
export function percentile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(sorted.length, rank) - 1]!;
}

function stat(values: readonly (number | null)[]): SpawnTimeStat {
  const sorted = values.filter((v): v is number => v != null).sort((a, b) => a - b);
  return { n: sorted.length, p50: percentile(sorted, 50), p90: percentile(sorted, 90) };
}

export function spawnGroupOf(span: CellSpawnSpan): string {
  return `${span.poolHit ? "pool" : "cold-provision"} · ${span.copyKind ?? "unknown"} copy`;
}

export function summarizeSpawnTimes(spans: readonly CellSpawnSpan[]): SpawnTimeGroup[] {
  const groups = new Map<string, CellSpawnSpan[]>([["all", [...spans]]]);
  for (const span of spans) {
    const g = spawnGroupOf(span);
    groups.set(g, [...(groups.get(g) ?? []), span]);
  }
  return [...groups].filter(([, rows]) => rows.length > 0).map(([group, rows]) => ({
    group,
    spans: rows.length,
    outcomes: {
      output: rows.filter((r) => r.outcome === "output").length,
      ready: rows.filter((r) => r.outcome === "ready").length,
      failed: rows.filter((r) => r.outcome === "failed").length,
    },
    gitImage: {
      hit: rows.filter((r) => r.gitImage === "hit").length,
      miss: rows.filter((r) => r.gitImage === "miss").length,
      refresh: rows.filter((r) => r.gitImage === "refresh").length,
      off: rows.filter((r) => r.gitImage === "off").length,
    },
    files: stat(rows.map((r) => r.fileCount)),
    phases: Object.fromEntries(SPAWN_TIME_PHASES.map((phase) => [phase, stat(rows.map((r) => r.ms[phase]))])) as Record<SpawnTimePhase, SpawnTimeStat>,
  }));
}

const ms = (v: number | null): string => (v == null ? "-" : v >= 10_000 ? `${(v / 1000).toFixed(1)}s` : `${v}ms`);

export function renderSpawnTimes(machine: CellSpawnMachine, groups: readonly SpawnTimeGroup[], window: string): string[] {
  const lines = [`cell spawn times (${window}) · ${machine.os}/${machine.arch} · ${machine.fs ?? "unknown fs"} · ${machine.cpus} cpus · ${machine.memoryGb} GB · ${machine.nodeKind}`];
  if (groups.length === 0) {
    lines.push("no Cell spawns recorded yet");
    return lines;
  }
  for (const g of groups) {
    lines.push("");
    lines.push(`${g.group}: ${g.spans} spawn(s) · output ${g.outcomes.output} · ready ${g.outcomes.ready} · failed ${g.outcomes.failed} · git image hit ${g.gitImage.hit} / miss ${g.gitImage.miss} / refresh ${g.gitImage.refresh} · files p50 ${g.files.p50 ?? "-"}`);
    lines.push(`  ${"phase".padEnd(16)}${"n".padStart(6)}${"p50".padStart(10)}${"p90".padStart(10)}`);
    for (const phase of SPAWN_TIME_PHASES) {
      const s = g.phases[phase];
      if (s.n === 0) continue;
      lines.push(`  ${phase.padEnd(16)}${String(s.n).padStart(6)}${ms(s.p50).padStart(10)}${ms(s.p90).padStart(10)}`);
    }
  }
  return lines;
}
