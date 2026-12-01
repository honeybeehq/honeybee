import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_MESSAGE_BYTES, acceptFor, decodeFrames, encodeFrame, frameSize } from "../src/ws.ts";

function unmask(frame: Buffer): Buffer {
  const length = frame[1]! & 0x7f;
  const offset = length === 126 ? 4 : length === 127 ? 10 : 2;
  const mask = frame.subarray(offset, offset + 4);
  return Buffer.from(frame.subarray(offset + 4).map((byte, index) => byte ^ mask[index % 4]!));
}

test("client frames are masked and carry their length", () => {
  for (const size of [5, 300, 70000]) {
    const payload = Buffer.alloc(size, 7);
    const frame = encodeFrame(0x1, payload);
    assert.equal(frame[0], 0x81);
    assert.ok((frame[1]! & 0x80) !== 0);
    assert.deepEqual(unmask(frame), payload);
  }
});

test("server frames decode across reads, and oversized or masked ones are refused", () => {
  const frame = Buffer.concat([Buffer.from([0x81, 5]), Buffer.from("hello")]);
  const partial = decodeFrames(frame.subarray(0, 4));
  assert.equal(partial.frames.length, 0);
  assert.equal(partial.rest.length, 4);
  const whole = decodeFrames(Buffer.concat([frame, Buffer.from([0x8a, 0])]));
  assert.deepEqual(whole.frames.map((entry) => [entry.opcode, entry.payload.toString()]), [[1, "hello"], [10, ""]]);
  const big = Buffer.alloc(10);
  big[0] = 0x81;
  big[1] = 127;
  big.writeBigUInt64BE(BigInt(MAX_MESSAGE_BYTES + 1), 2);
  assert.match(decodeFrames(big).error ?? "", /too large/);
  assert.match(decodeFrames(Buffer.from([0x81, 0x81, 0, 0, 0, 0, 0])).error ?? "", /masked/);
});

test("the upgrade answer is checked against RFC 6455's example", () => {
  assert.equal(acceptFor("dGhlIHNhbXBsZSBub25jZQ=="), "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=");
});

test("a frame's size is known from its header, so a large frame is joined once, not on every read", () => {
  assert.equal(frameSize(Buffer.from([0x81])), null);
  assert.equal(frameSize(Buffer.from([0x81, 5])), 7);
  assert.equal(frameSize(Buffer.from([0x81, 126])), null);
  assert.equal(frameSize(Buffer.from([0x81, 126, 0x01, 0x00])), 260);
  assert.equal(frameSize(Buffer.from([0x81, 0x85])), "invalid");
});
