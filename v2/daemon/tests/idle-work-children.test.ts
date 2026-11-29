import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AuditRow } from "../../core/src/types.ts";
import type { AuditTailResult, SpawnResult, ViewResult } from "../src/protocol.ts";
import { makeDaemonDir, startDaemon, waitFor } from "./helpers.ts";

const AGENT = fileURLToPath(new URL("./fixtures/bg-agent.mjs", import.meta.url));
const IDLE_WINDOW_MS = 1_500;

async function rig(env: Record<string, string> = {}) {
  const made = makeDaemonDir({
    idleWindowMs: IDLE_WINDOW_MS,
    agents: { bgstub: { command: process.execPath, args: [AGENT], adapter: "stub", env } },
  });
  const daemon = await startDaemon(made.dir, { platform: process.platform });
  const client = await daemon.client();
  const view = async (beeId: string) => client.request<ViewResult>("view", { beeId });
  const audit = async (beeId: string): Promise<AuditRow[]> => (await client.request<AuditTailResult>("audit.tail", { beeId, limit: 500 })).rows;
  const cleanup = async () => { client.close(); await daemon.stop(); made.cleanup(); };
  return { dir: made.dir, client, view, audit, cleanup };
}

const stoppedReason = (rows: AuditRow[], generation: number) => rows
  .filter((row) => row.kind === "runtime.updated")
  .map((row) => row.payload as { runtime: { generation: number; state: string }; exitDetail?: string })
  .find((payload) => payload.runtime.generation === generation && payload.runtime.state === "stopped")?.exitDetail;

test("an idle runtime with a background child is kept past the idle window; the child's end wakes the harness, then the idle window stops it", { timeout: 120_000 }, async () => {
  const r = await rig();
  try {
    const { beeId } = await r.client.request<SpawnResult>("spawn", { name: "bg", agent: "bgstub", cwd: r.dir });
    await waitFor(async () => (await r.view(beeId)).view.runtimeState === "idle" ? true : null, "booted", 30_000);
    await r.client.request("send", { beeId, body: "@bg:5000" });
    await waitFor(async () => (await r.audit(beeId)).some((row) => row.kind === "runtime.idle_kept") ? true : null, "kept while the child runs", 30_000);
    const kept = (await r.audit(beeId)).find((row) => row.kind === "runtime.idle_kept")!.payload as { generation: number; children: Array<{ pid: number; command: string }> };
    assert.equal(kept.generation, 1);
    assert.equal(kept.children.length, 1, "the agent itself is part of the boot baseline; only the new child is work");
    assert.match(kept.children[0]!.command, /setTimeout/);
    assert.equal((await r.view(beeId)).view.runtimeState, "idle", "past the idle window, not stopped");
    await waitFor(async () => (await r.audit(beeId)).filter((row) => row.kind === "output.recorded").length >= 2 ? true : null, "the harness woke itself when the child ended", 30_000);
    assert.equal((await r.view(beeId)).view.generation, 1, "the same runtime ran the woken turn");
    await waitFor(async () => (await r.view(beeId)).view.runtimeState === "stopped" ? true : null, "stopped at the idle window once nothing is left", 30_000);
    assert.equal(stoppedReason(await r.audit(beeId), 1), "idle_window");
  } finally {
    await r.cleanup();
  }
});

test("a runtime with only its boot-time children and its MCP servers still stops at the idle window", { timeout: 120_000 }, async () => {
  const r = await rig({ BG_BOOT_HELPER: "1" });
  try {
    const config = join(r.dir, "mcp.json");
    writeFileSync(config, JSON.stringify({ mcpServers: { lab: { command: process.execPath, args: ["-e", "setTimeout(() => {}, 3600000)", "lab-mcp-server"] } } }));
    const { beeId } = await r.client.request<SpawnResult>("spawn", { name: "mcp", agent: "bgstub", cwd: r.dir, args: ["--mcp-config", config] });
    await waitFor(async () => (await r.view(beeId)).view.runtimeState === "idle" ? true : null, "booted", 30_000);
    await r.client.request("send", { beeId, body: "hello" });
    await waitFor(async () => (await r.view(beeId)).view.runtimeState === "stopped" ? true : null, "stopped at the idle window", 30_000);
    const rows = await r.audit(beeId);
    assert.equal(rows.some((row) => row.kind === "runtime.idle_kept"), false, "neither the boot helper nor the MCP server keeps the runtime");
    assert.equal(stoppedReason(rows, 1), "idle_window");
  } finally {
    await r.cleanup();
  }
});
