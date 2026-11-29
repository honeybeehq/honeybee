import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const emit = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const sleeper = (ms) => spawn(process.execPath, ["-e", `setTimeout(() => {}, ${ms})`], { stdio: "ignore" });
const mcpConfig = process.argv.indexOf("--mcp-config");
let mcpStarted = false;

if (process.env.BG_BOOT_HELPER === "1") sleeper(3_600_000);
emit({ event: "ready", sessionId: `bg-${process.pid}` });

function startMcpServers() {
  if (mcpStarted || mcpConfig < 0) return;
  mcpStarted = true;
  const { mcpServers } = JSON.parse(readFileSync(process.argv[mcpConfig + 1], "utf8"));
  for (const server of Object.values(mcpServers)) spawn(server.command, server.args ?? [], { stdio: "ignore" });
}

createInterface({ input: process.stdin }).on("line", (line) => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (message.type !== "message") return;
  startMcpServers();
  emit({ event: "turn_started", messageId: message.id });
  const background = /@bg:(\d+)/.exec(String(message.body));
  if (background) {
    sleeper(Number(background[1])).on("exit", () => {
      emit({ event: "turn_started" });
      emit({ event: "text", text: "background work finished" });
      emit({ event: "turn_ended", ok: true });
    });
    emit({ event: "text", text: "started background work" });
  } else {
    emit({ event: "text", text: "ok" });
  }
  emit({ event: "turn_ended", messageId: message.id, ok: true });
});
