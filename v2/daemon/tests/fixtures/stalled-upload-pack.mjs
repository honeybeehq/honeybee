import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

const [release, ...args] = process.argv.slice(2);
const child = spawn("git", ["upload-pack", ...args], { stdio: ["pipe", "pipe", "inherit"] });
process.stdin.pipe(child.stdin);
process.stdout.on("error", () => child.kill());
let ended = false;
let stalled = false;
let pending = Buffer.alloc(0);

function forwardWholeLines() {
  while (!stalled && pending.length >= 4) {
    const length = Number.parseInt(pending.subarray(0, 4).toString("latin1"), 16);
    const size = Number.isNaN(length) || length < 4 ? 4 : length;
    if (pending.length < size) return;
    const line = pending.subarray(0, size);
    pending = pending.subarray(size);
    process.stdout.write(line);
    if (line.includes("PACK")) stalled = true;
  }
}

function flush() {
  process.stdout.write(pending);
  pending = Buffer.alloc(0);
  if (ended) process.stdout.end();
}

child.stdout.on("end", () => {
  ended = true;
  if (!stalled) flush();
});
child.stdout.on("data", (chunk) => {
  if (stalled && existsSync(release)) {
    process.stdout.write(chunk);
    return;
  }
  pending = Buffer.concat([pending, chunk]);
  if (stalled) return;
  forwardWholeLines();
  if (!stalled) return;
  const wait = setInterval(() => {
    if (!existsSync(release)) return;
    clearInterval(wait);
    flush();
  }, 100);
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
