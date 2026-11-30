import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { KernelLink, RECONNECT_MS } from "../src/kernel.ts";
import { acceptFor } from "../src/ws.ts";

function unmaskText(frame: Buffer): string {
  const length = frame[1]! & 0x7f;
  const offset = length === 126 ? 4 : 2;
  const size = length === 126 ? frame.readUInt16BE(2) : length;
  const mask = frame.subarray(offset, offset + 4);
  return Buffer.from(frame.subarray(offset + 4, offset + 4 + size).map((byte, index) => byte ^ mask[index % 4]!)).toString("utf8");
}

test("after a listener fails the instanceId check, the token is not sent to that endpoint file again", async () => {
  const hellos: string[] = [];
  const server = createServer();
  server.on("upgrade", (request, socket) => {
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptFor(String(request.headers["sec-websocket-key"]))}\r\n\r\n`);
    socket.on("data", (chunk: Buffer) => {
      const text = unmaskText(chunk);
      if (!text.includes("hello")) return;
      hellos.push(text);
      const reply = Buffer.from(JSON.stringify({ type: "hello", ok: true, instanceId: "someone-else" }));
      socket.write(Buffer.concat([Buffer.from([0x81, reply.length]), reply]));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const home = mkdtempSync(join(tmpdir(), "skep-kernel-"));
  writeFileSync(join(home, "kernel.endpoint.json"), JSON.stringify({ port, token: "secret", pid: process.pid, instanceId: "the-kernel" }), { mode: 0o600 });
  const link = new KernelLink(home, () => undefined);
  link.start();
  await link.first;
  await new Promise((resolve) => setTimeout(resolve, RECONNECT_MS * 2 + 500));
  link.stop();
  server.close();
  assert.equal(hellos.length, 1);
  assert.equal(link.answering, false);
  assert.equal(link.refusal, "wrong_instance");
});
