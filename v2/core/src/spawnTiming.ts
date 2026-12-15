/**
 * Cell spawn-time spans: shared vocabulary for the clock marks the HSR driver,
 * the Cell provisioning worker and the daemon collect for one spawn.
 *
 * Collection is clock reads only. `spawnClock` is a high-resolution epoch
 * clock that is comparable across worker threads (each thread's
 * `performance.timeOrigin + performance.now()` is anchored to the same wall
 * clock), so a provisioning worker's stamps line up with the main thread's.
 */
import { performance } from "node:perf_hooks";

export const spawnClock = (): number => performance.timeOrigin + performance.now();

/** Driver marks, in spawn order. */
export type SpawnMark = "launched" | "booted" | "output";

export type GitImageOutcome = "hit" | "miss" | "refresh" | "off";

/** What one provisioning (or warm-pool claim) measured, in milliseconds. */
export interface ProvisionTiming {
  poolHit: boolean;
  /** Raw Honeybee copy mode; null on a replay that placed nothing. */
  copyMode: "image-cow" | "cow" | "clone" | null;
  gitImage: GitImageOutcome;
  /** True when every step was already recorded (a replayed provisioning). */
  replayed: boolean;
  ms: {
    poolClaim: number | null;
    gitImage: number | null;
    packCopy: number | null;
    hygiene: number | null;
    checkout: number | null;
    warm: number | null;
    restore: number | null;
  };
}

export const FILE_BUCKETS = ["lt1k", "1k_5k", "5k_20k", "20k_100k", "ge100k"] as const;
export type FileBucket = (typeof FILE_BUCKETS)[number];

export function fileBucketOf(files: number | null): FileBucket | null {
  if (files == null || !Number.isFinite(files) || files < 0) return null;
  if (files < 1_000) return "lt1k";
  if (files < 5_000) return "1k_5k";
  if (files < 20_000) return "5k_20k";
  if (files < 100_000) return "20k_100k";
  return "ge100k";
}

export function copyKindOf(mode: ProvisionTiming["copyMode"]): "cow" | "cold" | null {
  if (mode == null) return null;
  return mode === "clone" ? "cold" : "cow";
}
