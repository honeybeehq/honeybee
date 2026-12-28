import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { validatePeerArtifact } from "../../harness/src/processIdentity.ts";

export interface HostPowerReading {
  capabilities: number | null;
  onBattery: boolean | null;
  asleepMs: number | null;
}

export const HOST_CAP_CPU = 0x01;
export const HOST_CAP_GRAPHICS = 0x02;
export const DARK_WAKE_RECHECK_MS = 15_000;
export const DARK_WAKE_STUCK_RELEASE_MS = 10 * 60_000;
export const DARK_WAKE_HOLD_CODE = "mac_dark_wake" as const;
export const DARK_WAKE_HOLD_MESSAGE = "Waiting for full wake (Mac is sleeping on battery)" as const;
export const SLEEP_INTERRUPTED_MESSAGE = "Stopped because the Mac went to sleep" as const;
export const SLEEP_RETRY_PENDING_MESSAGE = "Interrupted by Mac sleep; will retry after full wake" as const;
export const SLEEP_GROWTH_MIN_MS = 1_000;

interface NativePowerBridge {
  hostPower?: (clockOnly?: boolean) => unknown;
}

let cachedBridge: NativePowerBridge | null | undefined;

function loadNativePowerBridge(): NativePowerBridge | null {
  if (cachedBridge !== undefined) return cachedBridge;
  if (process.platform !== "darwin") {
    cachedBridge = null;
    return null;
  }
  try {
    const target = `${process.platform}-${process.arch}`;
    const root = fileURLToPath(
      new URL(fileURLToPath(import.meta.url).endsWith(".ts") ? "../../../dist/v2/peercred/" : "./peercred/", import.meta.url),
    );
    const artifact = validatePeerArtifact(join(root, target), target);
    const bridge = createRequire(import.meta.url)(artifact) as NativePowerBridge;
    cachedBridge = bridge && typeof bridge.hostPower === "function" ? bridge : null;
  } catch {
    cachedBridge = null;
  }
  return cachedBridge;
}

export function decodeHostPowerReading(raw: unknown): HostPowerReading | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const capabilities = typeof obj.capabilities === "number" && Number.isSafeInteger(obj.capabilities) && obj.capabilities >= 0
    ? obj.capabilities
    : null;
  const onBattery = typeof obj.onBattery === "boolean" ? obj.onBattery : null;
  const asleepMs = typeof obj.asleepMs === "number" && Number.isFinite(obj.asleepMs) && obj.asleepMs >= 0
    ? obj.asleepMs
    : null;
  return { capabilities, onBattery, asleepMs };
}

export function readNativeHostPower(): HostPowerReading | null {
  if (process.platform !== "darwin") return null;
  const bridge = loadNativePowerBridge();
  if (!bridge?.hostPower) return null;
  try {
    return decodeHostPowerReading(bridge.hostPower(false));
  } catch {
    return null;
  }
}

export function readNativeHostAsleepMs(): number | null {
  if (process.platform !== "darwin") return null;
  const bridge = loadNativePowerBridge();
  if (!bridge?.hostPower) return null;
  try {
    return decodeHostPowerReading(bridge.hostPower(true))?.asleepMs ?? null;
  } catch {
    return null;
  }
}

export function isDarkWakeOnBattery(reading: HostPowerReading | null): boolean {
  if (!reading || reading.capabilities === null || reading.onBattery !== true) return false;
  return (reading.capabilities & HOST_CAP_CPU) !== 0 && (reading.capabilities & HOST_CAP_GRAPHICS) === 0;
}

export function isConnectionLossError(detail: string): boolean {
  const m = detail.toLowerCase();
  if (!m) return false;
  if (
    m.includes("bad request")
    || m.includes("invalid_request")
    || m.includes("invalid request")
    || m.includes("400")
    || m.includes("401")
    || m.includes("403")
    || m.includes("429")
    || m.includes("rate limit")
    || m.includes("rate_limit")
    || m.includes("usage limit")
    || m.includes("quota")
    || m.includes("unauthorized")
    || m.includes("not logged in")
    || m.includes("refusal")
  ) {
    return false;
  }
  return (
    m.includes("workspace routing discovery failed")
    || m.includes("reconnecting")
    || m.includes("connection")
    || m.includes("network")
    || m.includes("econnreset")
    || m.includes("econnrefused")
    || m.includes("econn")
    || m.includes("etimedout")
    || m.includes("enotfound")
    || m.includes("enetdown")
    || m.includes("enetunreach")
    || m.includes("ehostunreach")
    || m.includes("epipe")
    || m.includes("socket hang up")
    || m.includes("socket closed")
    || m.includes("stream disconnected")
    || m.includes("stream closed")
    || m.includes("transport")
    || m.includes("fetch failed")
    || m.includes("broken pipe")
    || m.includes("unexpected eof")
    || m.includes("timed out")
    || m.includes("timeout")
    || m.includes("dns")
    || m.includes("error sending request")
    || m.includes("failed to lookup")
    || m.includes("reset by peer")
    || m.includes("disconnected")
    || m.includes("unexpected end of file")
    || m.includes("channel closed")
    || m.includes("offline")
    || m.includes("unreachable")
  );
}

export function scheduleCollapseKeyOf(idempotencyKey: string | undefined): string | null {
  if (!idempotencyKey) return null;
  const match = /^(.+:sched:).+:(?:send|seed)$/.exec(idempotencyKey);
  return match ? match[1]! : null;
}

export interface HostPowerMonitorOptions {
  platform?: NodeJS.Platform;
  read?: () => HostPowerReading | null;
  readAsleepMs?: () => number | null;
  now?: () => number;
  recheckMs?: number;
  stuckReleaseMs?: number;
  log?: (line: string) => void;
}

export class HostPowerMonitor {
  private readonly enabled: boolean;
  private readonly readFn: () => HostPowerReading | null;
  private readonly readAsleepFn: () => number | null;
  private readonly now: () => number;
  private readonly recheckMs: number;
  private readonly stuckReleaseMs: number;
  private readonly log: (line: string) => void;
  private holdActive = false;
  private holdSince: number | null = null;
  private nextRecheckAt: number | null = null;
  private lastAsleepMs: number | null = null;
  private lastAsleepGrowthAt: number | null = null;
  private stuckReleased = false;
  private stepEpoch = -1;
  private stepHoldDecision: boolean | null = null;
  private stepAsleepMs: number | null | undefined = undefined;

  constructor(opts: HostPowerMonitorOptions = {}) {
    const platform = opts.platform ?? process.platform;
    this.enabled = platform === "darwin" || opts.read !== undefined || opts.readAsleepMs !== undefined;
    this.readFn = opts.read ?? readNativeHostPower;
    this.readAsleepFn = opts.readAsleepMs ?? (opts.read ? () => decodeHostPowerReading(opts.read!())?.asleepMs ?? null : readNativeHostAsleepMs);
    this.now = opts.now ?? Date.now;
    this.recheckMs = opts.recheckMs ?? DARK_WAKE_RECHECK_MS;
    this.stuckReleaseMs = opts.stuckReleaseMs ?? DARK_WAKE_STUCK_RELEASE_MS;
    this.log = opts.log ?? (() => {});
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  get isHolding(): boolean {
    return this.holdActive;
  }

  get heldSince(): number | null {
    return this.holdSince;
  }

  recheckDueAt(): number | null {
    return this.holdActive ? this.nextRecheckAt : null;
  }

  recheckDelayMs(): number | null {
    if (!this.holdActive || this.nextRecheckAt === null) return null;
    return Math.max(0, this.nextRecheckAt - this.now());
  }

  beginStep(epoch: number): void {
    this.stepEpoch = epoch;
    this.stepHoldDecision = null;
    this.stepAsleepMs = undefined;
  }

  clearHoldIfIdle(): void {
    if (!this.holdActive) return;
    this.holdActive = false;
    this.holdSince = null;
    this.nextRecheckAt = null;
    this.stepHoldDecision = null;
  }

  private safeRead(): HostPowerReading | null {
    if (!this.enabled) return null;
    try {
      return decodeHostPowerReading(this.readFn());
    } catch {
      return null;
    }
  }

  private safeReadAsleepMs(): number | null {
    if (!this.enabled) return null;
    try {
      const v = this.readAsleepFn();
      return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
    } catch {
      return null;
    }
  }

  readAsleepMs(epoch = this.stepEpoch): number | null {
    if (!this.enabled) return null;
    if (epoch >= 0 && this.stepEpoch === epoch && this.stepAsleepMs !== undefined) {
      return this.stepAsleepMs;
    }
    const asleepMs = this.safeReadAsleepMs();
    if (epoch >= 0) {
      this.stepEpoch = epoch;
      this.stepAsleepMs = asleepMs;
    }
    if (asleepMs !== null && this.lastAsleepMs !== null && asleepMs - this.lastAsleepMs >= SLEEP_GROWTH_MIN_MS) {
      this.lastAsleepMs = asleepMs;
      this.lastAsleepGrowthAt = this.now();
      this.stuckReleased = false;
    }
    return asleepMs;
  }

  shouldHoldAutomatedStart(epoch = this.stepEpoch): boolean {
    if (!this.enabled) return false;
    if (epoch >= 0 && this.stepEpoch === epoch && this.stepHoldDecision !== null) {
      return this.stepHoldDecision;
    }
    const now = this.now();
    if (this.holdActive && this.nextRecheckAt !== null && now < this.nextRecheckAt) {
      this.stepEpoch = epoch;
      this.stepHoldDecision = true;
      return true;
    }
    const reading = this.safeRead();
    if (epoch >= 0 && reading) {
      this.stepAsleepMs = reading.asleepMs;
    }
    const decision = this.evaluate(reading, now);
    this.stepEpoch = epoch;
    this.stepHoldDecision = decision;
    return decision;
  }

  private evaluate(reading: HostPowerReading | null, now: number): boolean {
    const asleepMs = reading?.asleepMs ?? null;
    if (asleepMs !== null) {
      if (this.lastAsleepMs !== null && asleepMs - this.lastAsleepMs >= SLEEP_GROWTH_MIN_MS) {
        this.lastAsleepMs = asleepMs;
        this.lastAsleepGrowthAt = now;
        this.stuckReleased = false;
      } else if (this.lastAsleepMs === null) {
        this.lastAsleepMs = asleepMs;
        this.lastAsleepGrowthAt = now;
      }
    }
    if (!isDarkWakeOnBattery(reading)) {
      if (this.holdActive) {
        this.log(`host_power.dark_wake.released reason=full_wake capabilities=${reading?.capabilities ?? "null"} onBattery=${reading?.onBattery ?? "null"} asleepMs=${asleepMs ?? "null"}`);
      }
      this.holdActive = false;
      this.holdSince = null;
      this.nextRecheckAt = null;
      this.stuckReleased = false;
      return false;
    }
    if (this.stuckReleased) return false;
    if (!this.holdActive) {
      this.holdActive = true;
      this.holdSince = now;
      this.lastAsleepMs = asleepMs;
      this.lastAsleepGrowthAt = now;
      this.nextRecheckAt = Math.min(now + this.recheckMs, now + this.stuckReleaseMs);
      this.log(`host_power.dark_wake.held capabilities=${reading!.capabilities} asleepMs=${asleepMs ?? "null"}`);
      return true;
    }
    const growthAt = this.lastAsleepGrowthAt ?? this.holdSince ?? now;
    if (now - growthAt >= this.stuckReleaseMs) {
      this.holdActive = false;
      this.holdSince = null;
      this.nextRecheckAt = null;
      this.stuckReleased = true;
      this.log(`host_power.dark_wake.stuck_release heldMs=${now - growthAt} asleepMs=${asleepMs ?? "null"}`);
      return false;
    }
    this.nextRecheckAt = Math.min(now + this.recheckMs, growthAt + this.stuckReleaseMs);
    return true;
  }
}
