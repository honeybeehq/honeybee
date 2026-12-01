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

test("a kernel that answers pings but never answers an act lets go of it, so skep can finish it on hived with the same key", async () => {
  const server = createServer();
  server.on("upgrade", (request, socket) => {
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptFor(String(request.headers["sec-websocket-key"]))}\r\n\r\n`);
    socket.on("data", (chunk: Buffer) => {
      if ((chunk[0]! & 0x0f) === 0x9) {
        socket.write(Buffer.from([0x8a, 0]));
        return;
      }
      const text = unmaskText(chunk);
      if (!text.includes("hello")) return;
      const reply = Buffer.from(JSON.stringify({ type: "hello", ok: true, instanceId: "the-kernel" }));
      socket.write(Buffer.concat([Buffer.from([0x81, reply.length]), reply]));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const home = mkdtempSync(join(tmpdir(), "skep-kernel-"));
  writeFileSync(join(home, "kernel.endpoint.json"), JSON.stringify({ port, token: "secret", pid: process.pid, instanceId: "the-kernel" }), { mode: 0o600 });
  const link = new KernelLink(home, () => undefined, 400);
  link.start();
  await link.first;
  assert.equal(link.answering, true);
  const started = Date.now();
  const outcome = await link.execute("k1", "mail.send", { beeId: "b", body: "x", urgency: "next" });
  link.stop();
  server.close();
  assert.ok("lost" in outcome, JSON.stringify(outcome));
  assert.ok(Date.now() - started < 2000);
});

test("7: a listener that takes the hello and stays silent gets the token at most three times until the endpoint file changes", async () => {
  const hellos: string[] = [];
  const server = createServer();
  server.on("upgrade", (request, socket) => {
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptFor(String(request.headers["sec-websocket-key"]))}\r\n\r\n`);
    socket.on("data", (chunk: Buffer) => {
      if (unmaskText(chunk).includes("hello")) hellos.push("hello");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const home = mkdtempSync(join(tmpdir(), "skep-kernel-"));
  writeFileSync(join(home, "kernel.endpoint.json"), JSON.stringify({ port, token: "secret", pid: process.pid, instanceId: "the-kernel" }), { mode: 0o600 });
  const link = new KernelLink(home, () => undefined);
  link.start();
  await new Promise((resolve) => setTimeout(resolve, RECONNECT_MS * 5 + 1500));
  link.stop();
  server.close();
  assert.equal(hellos.length, 3);
  assert.equal(link.refusal, "silent");
});
