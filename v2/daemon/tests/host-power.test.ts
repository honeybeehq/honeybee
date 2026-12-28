import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DARK_WAKE_RECHECK_MS,
  DARK_WAKE_STUCK_RELEASE_MS,
  HOST_CAP_CPU,
  HOST_CAP_GRAPHICS,
  HostPowerMonitor,
  SLEEP_GROWTH_MIN_MS,
  decodeHostPowerReading,
  isConnectionLossError,
  isDarkWakeOnBattery,
  readNativeHostAsleepMs,
  readNativeHostPower,
  scheduleCollapseKeyOf,
  type HostPowerReading,
} from "../src/hostPower.ts";

test("isDarkWakeOnBattery only holds for CPU without Graphics on battery and fails open on unreadable or awake states", () => {
  assert.equal(isDarkWakeOnBattery({ capabilities: HOST_CAP_CPU | 0x08, onBattery: true, asleepMs: 100 }), true);
  assert.equal(isDarkWakeOnBattery({ capabilities: HOST_CAP_CPU, onBattery: true, asleepMs: 0 }), true);
  assert.equal(isDarkWakeOnBattery({ capabilities: HOST_CAP_CPU | HOST_CAP_GRAPHICS | 0x04 | 0x08, onBattery: false, asleepMs: 0 }), false);
  assert.equal(isDarkWakeOnBattery({ capabilities: HOST_CAP_CPU | HOST_CAP_GRAPHICS | 0x04 | 0x08, onBattery: true, asleepMs: 0 }), false);
  assert.equal(isDarkWakeOnBattery({ capabilities: HOST_CAP_CPU | 0x08, onBattery: false, asleepMs: 100 }), false);
  assert.equal(isDarkWakeOnBattery({ capabilities: 0, onBattery: true, asleepMs: 100 }), false);
  assert.equal(isDarkWakeOnBattery({ capabilities: null, onBattery: true, asleepMs: 100 }), false);
  assert.equal(isDarkWakeOnBattery({ capabilities: HOST_CAP_CPU, onBattery: null, asleepMs: 100 }), false);
  assert.equal(isDarkWakeOnBattery(null), false);
});

test("decodeHostPowerReading sanitizes invalid or throwing inputs safely", () => {
  assert.equal(decodeHostPowerReading(null), null);
  assert.equal(decodeHostPowerReading("bad"), null);
  assert.deepEqual(decodeHostPowerReading({ capabilities: -1, onBattery: "yes", asleepMs: Number.NaN }), {
    capabilities: null,
    onBattery: null,
    asleepMs: null,
  });
  assert.deepEqual(decodeHostPowerReading({ capabilities: 15, onBattery: false, asleepMs: 42 }), {
    capabilities: 15,
    onBattery: false,
    asleepMs: 42,
  });
});

test("scheduleCollapseKeyOf only matches Pollinate schedule idempotency keys", () => {
  assert.equal(scheduleCollapseKeyOf("nightly:sched:2026-12-28T08:00:00.000Z:send"), "nightly:sched:");
  assert.equal(scheduleCollapseKeyOf("team:daily:sched:2026-12-28T08:00:00.000Z:seed"), "team:daily:sched:");
  assert.equal(scheduleCollapseKeyOf("mon:poll:2026-12-28T08:00:00.000Z:send"), null);
  assert.equal(scheduleCollapseKeyOf("hook:wh:abc123:send"), null);
  assert.equal(scheduleCollapseKeyOf("manual:xyz:send"), null);
  assert.equal(scheduleCollapseKeyOf(undefined), null);
});

test("isConnectionLossError distinguishes connection loss from auth, quota, and bad requests", () => {
  assert.equal(isConnectionLossError("workspace routing discovery failed"), true);
  assert.equal(isConnectionLossError("API Error: Connection error (ECONNRESET)"), true);
  assert.equal(isConnectionLossError("stream disconnected before completion"), true);
  assert.equal(isConnectionLossError('{"detail":"Bad Request"}'), false);
  assert.equal(isConnectionLossError("HTTP 400 invalid_request"), false);
  assert.equal(isConnectionLossError("HTTP 401 unauthorized"), false);
  assert.equal(isConnectionLossError("429 rate limit exceeded"), false);
  assert.equal(isConnectionLossError("usage limit reached"), false);
});

test("HostPowerMonitor makes zero native calls on linux and fails open when reader throws", () => {
  let calls = 0;
  const linux = new HostPowerMonitor({ platform: "linux" });
  assert.equal(linux.isEnabled, false);
  assert.equal(linux.shouldHoldAutomatedStart(1), false);
  assert.equal(linux.readAsleepMs(), null);

  const throwing = new HostPowerMonitor({
    platform: "darwin",
    read: () => {
      calls += 1;
      throw new Error("iokit failed");
    },
  });
  assert.equal(throwing.shouldHoldAutomatedStart(1), false);
  assert.equal(calls, 1);
});

test("HostPowerMonitor caches per step, rechecks slowly while held, keeps holding across 3 days of growing asleepMs, and releases on stuck 10-minute run", () => {
  let now = 1_000_000;
  let reading: HostPowerReading = { capabilities: HOST_CAP_CPU | 0x08, onBattery: true, asleepMs: 5_000 };
  let calls = 0;
  const logs: string[] = [];
  const monitor = new HostPowerMonitor({
    platform: "darwin",
    now: () => now,
    read: () => {
      calls += 1;
      return { ...reading };
    },
    log: (line) => logs.push(line),
  });

  monitor.beginStep(1);
  assert.equal(monitor.shouldHoldAutomatedStart(1), true);
  assert.equal(monitor.shouldHoldAutomatedStart(1), true);
  assert.equal(calls, 1);

  now += DARK_WAKE_RECHECK_MS - 1;
  monitor.beginStep(2);
  assert.equal(monitor.shouldHoldAutomatedStart(2), true);
  assert.equal(calls, 1);

  for (let day = 1; day <= 3; day++) {
    now += 24 * 60 * 60_000;
    reading = { capabilities: HOST_CAP_CPU | 0x08, onBattery: true, asleepMs: reading.asleepMs! + 23 * 60 * 60_000 };
    monitor.beginStep(10 + day);
    assert.equal(monitor.shouldHoldAutomatedStart(10 + day), true);
  }
  assert.equal(logs.some(line => line.includes("stuck_release")), false);

  now += DARK_WAKE_STUCK_RELEASE_MS - 1_000;
  monitor.beginStep(20);
  assert.equal(monitor.shouldHoldAutomatedStart(20), true);

  now += 1_000;
  monitor.beginStep(21);
  assert.equal(monitor.shouldHoldAutomatedStart(21), false);
  assert.equal(logs.some(line => line.includes("host_power.dark_wake.stuck_release")), true);

  now += DARK_WAKE_RECHECK_MS;
  monitor.beginStep(22);
  assert.equal(monitor.shouldHoldAutomatedStart(22), false);

  reading = { capabilities: HOST_CAP_CPU | 0x08, onBattery: true, asleepMs: reading.asleepMs! + 60_000 };
  now += 60_000;
  monitor.beginStep(23);
  assert.equal(monitor.shouldHoldAutomatedStart(23), true);

  reading = { capabilities: HOST_CAP_CPU | HOST_CAP_GRAPHICS | 0x04 | 0x08, onBattery: true, asleepMs: reading.asleepMs };
  now += DARK_WAKE_RECHECK_MS;
  monitor.beginStep(24);
  assert.equal(monitor.shouldHoldAutomatedStart(24), false);
  assert.equal(logs.some(line => line.includes("host_power.dark_wake.released reason=full_wake")), true);
});

test("1 ms and sub-second asleepMs rounding jitter does not reset the 10-minute stuck-hold release timer", () => {
  let now = 5_000_000;
  let asleepMs = 10_000;
  const logs: string[] = [];
  const monitor = new HostPowerMonitor({
    platform: "darwin",
    now: () => now,
    read: () => ({ capabilities: HOST_CAP_CPU | 0x08, onBattery: true, asleepMs }),
    readAsleepMs: () => asleepMs,
    log: (line) => logs.push(line),
  });

  monitor.beginStep(1);
  assert.equal(monitor.shouldHoldAutomatedStart(1), true);

  for (let i = 1; i <= 39; i++) {
    now += DARK_WAKE_RECHECK_MS;
    asleepMs = 10_000 + (i % 2 === 0 ? 1 : SLEEP_GROWTH_MIN_MS - 1);
    monitor.beginStep(1 + i);
    assert.equal(monitor.shouldHoldAutomatedStart(1 + i), true);
  }

  now += DARK_WAKE_RECHECK_MS;
  asleepMs = 10_000 + 1;
  monitor.beginStep(50);
  assert.equal(monitor.shouldHoldAutomatedStart(50), false);
  assert.equal(logs.some(line => line.includes("host_power.dark_wake.stuck_release")), true);
});

test("HostPowerMonitor.readAsleepMs uses clock-only reader and caches once per step", () => {
  let fullCalls = 0;
  let clockCalls = 0;
  const monitor = new HostPowerMonitor({
    platform: "darwin",
    read: () => {
      fullCalls += 1;
      return { capabilities: HOST_CAP_CPU | HOST_CAP_GRAPHICS | 0x0c, onBattery: false, asleepMs: 4_000 };
    },
    readAsleepMs: () => {
      clockCalls += 1;
      return 4_000;
    },
  });

  monitor.beginStep(1);
  assert.equal(monitor.readAsleepMs(1), 4_000);
  assert.equal(monitor.readAsleepMs(1), 4_000);
  assert.equal(monitor.readAsleepMs(1), 4_000);
  assert.equal(fullCalls, 0);
  assert.equal(clockCalls, 1);

  monitor.beginStep(2);
  assert.equal(monitor.shouldHoldAutomatedStart(2), false);
  assert.equal(monitor.readAsleepMs(2), 4_000);
  assert.equal(fullCalls, 1);
  assert.equal(clockCalls, 1);
});

test("native peercred addon reports valid hostPower and clock-only asleepMs on darwin and null on linux", () => {
  const reading = readNativeHostPower();
  const clockOnly = readNativeHostAsleepMs();
  if (process.platform === "darwin") {
    assert.ok(reading !== null);
    assert.equal(typeof reading.capabilities, "number");
    assert.equal(typeof reading.onBattery, "boolean");
    assert.equal(typeof reading.asleepMs, "number");
    assert.ok(reading.asleepMs! >= 0);
    assert.equal(typeof clockOnly, "number");
    assert.ok(clockOnly! >= 0);
    assert.equal(isDarkWakeOnBattery(reading), false);
  } else {
    assert.equal(reading, null);
    assert.equal(clockOnly, null);
  }
});
