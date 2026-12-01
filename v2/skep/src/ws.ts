import { createHash, randomBytes } from "node:crypto";
import { createConnection, type Socket } from "node:net";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
export const MAX_MESSAGE_BYTES = 16 * 1024 * 1024;

export interface WsHandlers {
  text(text: string): void;
  pong(): void;
  close(): void;
}

export function acceptFor(key: string): string {
  return createHash("sha1").update(key + GUID).digest("base64");
}

export function encodeFrame(opcode: number, payload: Buffer): Buffer {
  const mask = randomBytes(4);
  const length = payload.length;
  const head = length < 126 ? Buffer.from([0x80 | opcode, 0x80 | length]) : length < 65536 ? Buffer.from([0x80 | opcode, 0x80 | 126, length >> 8, length & 0xff]) : (() => {
    const big = Buffer.alloc(10);
    big[0] = 0x80 | opcode;
    big[1] = 0x80 | 127;
    big.writeBigUInt64BE(BigInt(length), 2);
    return big;
  })();
  const body = Buffer.alloc(length);
  for (let index = 0; index < length; index += 1) body[index] = payload[index]! ^ mask[index % 4]!;
  return Buffer.concat([head, mask, body]);
}

export interface Decoded {
  frames: Array<{ fin: boolean; opcode: number; payload: Buffer }>;
  rest: Buffer;
  error?: string;
}

export function decodeFrames(input: Buffer): Decoded {
  const frames: Decoded["frames"] = [];
  let at = 0;
  while (input.length - at >= 2) {
    const first = input[at]!;
    const second = input[at + 1]!;
    if ((second & 0x80) !== 0) return { frames, rest: Buffer.alloc(0), error: "the server masked a frame" };
    let length = second & 0x7f;
    let offset = at + 2;
    if (length === 126) {
      if (input.length - offset < 2) break;
      length = input.readUInt16BE(offset);
      offset += 2;
    } else if (length === 127) {
      if (input.length - offset < 8) break;
      const big = input.readBigUInt64BE(offset);
      if (big > BigInt(MAX_MESSAGE_BYTES)) return { frames, rest: Buffer.alloc(0), error: "a frame was too large" };
      length = Number(big);
      offset += 8;
    }
    if (length > MAX_MESSAGE_BYTES) return { frames, rest: Buffer.alloc(0), error: "a frame was too large" };
    if (input.length - offset < length) break;
    frames.push({ fin: (first & 0x80) !== 0, opcode: first & 0x0f, payload: input.subarray(offset, offset + length) });
    at = offset + length;
  }
  return { frames, rest: input.subarray(at) };
}

export class WsClient {
  private socket: Socket | null = null;
  private chunks: Buffer[] = [];
  private total = 0;
  private message: Buffer[] = [];
  private messageBytes = 0;
  private handshake = Buffer.alloc(0);
  private messageOpcode = 0;
  private closed = false;
  private readonly handlers: WsHandlers;

  constructor(handlers: WsHandlers) {
    this.handlers = handlers;
  }

  open(port: number, path: string, deadlineMs: number): Promise<boolean> {
    return new Promise((resolve) => {
      const key = randomBytes(16).toString("base64");
      const socket = createConnection({ host: "127.0.0.1", port });
      this.socket = socket;
      let upgraded = false;
      const timer = setTimeout(() => {
        if (!upgraded) {
          socket.destroy();
          resolve(false);
        }
      }, deadlineMs);
      socket.on("connect", () => {
        socket.write(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
      });
      socket.on("data", (chunk: Buffer) => {
        if (!upgraded) {
          this.handshake = Buffer.concat([this.handshake, chunk]);
          if (this.handshake.length > 64 * 1024) {
            clearTimeout(timer);
            socket.destroy();
            resolve(false);
            return;
          }
          const end = this.handshake.indexOf("\r\n\r\n");
          if (end < 0) return;
          const head = this.handshake.subarray(0, end).toString("latin1");
          const rest = Buffer.from(this.handshake.subarray(end + 4));
          this.handshake = Buffer.alloc(0);
          const accept = /\r\nsec-websocket-accept:\s*(\S+)/i.exec(head)?.[1];
          if (!/^HTTP\/1\.1 101/.test(head) || accept !== acceptFor(key)) {
            clearTimeout(timer);
            socket.destroy();
            resolve(false);
            return;
          }
          upgraded = true;
          clearTimeout(timer);
          resolve(true);
          if (rest.length > 0) this.take(rest);
        } else {
          this.take(chunk);
        }
        this.pump();
      });
      const finish = (): void => {
        clearTimeout(timer);
        if (!upgraded) resolve(false);
        this.shutdown();
      };
      socket.on("error", finish);
      socket.on("close", finish);
    });
  }

  sendText(text: string): void {
    this.socket?.write(encodeFrame(0x1, Buffer.from(text, "utf8")));
  }

  ping(payload: Buffer): void {
    this.socket?.write(encodeFrame(0x9, payload));
  }

  close(): void {
    if (this.socket && !this.closed) {
      try {
        this.socket.write(encodeFrame(0x8, Buffer.alloc(0)));
      } catch {
        undefined;
      }
    }
    this.socket?.destroy();
    this.shutdown();
  }

  private shutdown(): void {
    if (this.closed) return;
    this.closed = true;
    this.socket = null;
    this.handlers.close();
  }

  private take(chunk: Buffer): void {
    this.chunks.push(chunk);
    this.total += chunk.length;
  }

  private peek(count: number): Buffer {
    const parts: Buffer[] = [];
    let need = count;
    for (const chunk of this.chunks) {
      if (need <= 0) break;
      parts.push(chunk.subarray(0, need));
      need -= chunk.length;
    }
    return Buffer.concat(parts);
  }

  private consume(count: number): Buffer {
    const out = this.peek(count);
    let left = count;
    while (left > 0 && this.chunks.length > 0) {
      const first = this.chunks[0]!;
      if (first.length <= left) {
        this.chunks.shift();
        left -= first.length;
      } else {
        this.chunks[0] = first.subarray(left);
        left = 0;
      }
    }
    this.total -= count;
    return out;
  }

  private pump(): void {
    for (;;) {
      if (this.total < 2) return;
      const size = frameSize(this.peek(Math.min(this.total, 14)));
      if (size === "invalid") return this.close();
      if (size === null || size > this.total) return;
      const decoded = decodeFrames(this.consume(size));
      if (decoded.error) return this.close();
      for (const frame of decoded.frames) {
        if (frame.opcode === 0x9) this.socket?.write(encodeFrame(0xa, frame.payload));
        else if (frame.opcode === 0xa) this.handlers.pong();
        else if (frame.opcode === 0x8) return this.close();
        else if (frame.opcode === 0x1 || frame.opcode === 0x2 || frame.opcode === 0x0) {
          if (frame.opcode !== 0x0) {
            this.message = [];
            this.messageBytes = 0;
            this.messageOpcode = frame.opcode;
          }
          this.message.push(frame.payload);
          this.messageBytes += frame.payload.length;
          if (this.messageBytes > MAX_MESSAGE_BYTES) return this.close();
          if (frame.fin) {
            const whole = Buffer.concat(this.message);
            this.message = [];
            this.messageBytes = 0;
            if (this.messageOpcode === 0x1) this.handlers.text(whole.toString("utf8"));
          }
        }
      }
    }
  }
}

export function frameSize(head: Buffer): number | "invalid" | null {
  if (head.length < 2) return null;
  if ((head[1]! & 0x80) !== 0) return "invalid";
  const length = head[1]! & 0x7f;
  if (length < 126) return 2 + length;
  if (length === 126) return head.length < 4 ? null : 4 + head.readUInt16BE(2);
  if (head.length < 10) return null;
  const big = head.readBigUInt64BE(2);
  if (big > BigInt(MAX_MESSAGE_BYTES)) return "invalid";
  return 10 + Number(big);
}
