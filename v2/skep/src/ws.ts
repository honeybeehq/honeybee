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
  private buffer = Buffer.alloc(0);
  private message: Buffer[] = [];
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
        this.buffer = Buffer.concat([this.buffer, chunk]);
        if (!upgraded) {
          const end = this.buffer.indexOf("\r\n\r\n");
          if (end < 0) return;
          const head = this.buffer.subarray(0, end).toString("latin1");
          this.buffer = this.buffer.subarray(end + 4);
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

  private pump(): void {
    const decoded = decodeFrames(this.buffer);
    this.buffer = Buffer.from(decoded.rest);
    for (const frame of decoded.frames) {
      if (frame.opcode === 0x9) this.socket?.write(encodeFrame(0xa, frame.payload));
      else if (frame.opcode === 0xa) this.handlers.pong();
      else if (frame.opcode === 0x8) return this.close();
      else if (frame.opcode === 0x1 || frame.opcode === 0x2 || frame.opcode === 0x0) {
        if (frame.opcode !== 0x0) {
          this.message = [];
          this.messageOpcode = frame.opcode;
        }
        this.message.push(frame.payload);
        if (this.message.reduce((sum, part) => sum + part.length, 0) > MAX_MESSAGE_BYTES) return this.close();
        if (frame.fin) {
          const whole = Buffer.concat(this.message);
          this.message = [];
          if (this.messageOpcode === 0x1) this.handlers.text(whole.toString("utf8"));
        }
      }
    }
    if (decoded.error) this.close();
  }
}
