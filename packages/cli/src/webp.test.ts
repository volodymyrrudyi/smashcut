import { describe, expect, it } from "vitest";
import { muxAnimatedWebp } from "./webp";

/** Build a minimal RIFF WEBP container wrapping the given [fourCC, payload] chunks. */
function makeWebp(chunks: [string, Buffer][]): Buffer {
  const parts = chunks.map(([fourCC, data]) => {
    const pad = data.length & 1;
    const out = Buffer.alloc(8 + data.length + pad);
    out.write(fourCC, 0, 4, "ascii");
    out.writeUInt32LE(data.length, 4);
    data.copy(out, 8);
    return out;
  });
  const body = Buffer.concat(parts);
  const header = Buffer.alloc(12);
  header.write("RIFF", 0, 4, "ascii");
  header.writeUInt32LE(4 + body.length, 4);
  header.write("WEBP", 8, 4, "ascii");
  return Buffer.concat([header, body]);
}

function parseTopChunks(buf: Buffer): { fourCC: string; data: Buffer }[] {
  expect(buf.toString("ascii", 0, 4)).toBe("RIFF");
  expect(buf.readUInt32LE(4)).toBe(buf.length - 8);
  expect(buf.toString("ascii", 8, 12)).toBe("WEBP");
  const out: { fourCC: string; data: Buffer }[] = [];
  let pos = 12;
  while (pos < buf.length) {
    const fourCC = buf.toString("ascii", pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    out.push({ fourCC, data: buf.subarray(pos + 8, pos + 8 + size) });
    pos += 8 + size + (size & 1);
  }
  return out;
}

const readUInt24LE = (buf: Buffer, offset: number) => buf[offset] | (buf[offset + 1] << 8) | (buf[offset + 2] << 16);

describe("muxAnimatedWebp", () => {
  it("muxes opaque VP8 frames into a valid VP8X + ANIM + ANMF container with drift-free durations", () => {
    // Odd-length VP8 payload exercises RIFF padding inside ANMF.
    const frame = makeWebp([["VP8 ", Buffer.from([1, 2, 3, 4, 5])]]);
    const frames = Array.from({ length: 30 }, () => frame);
    const out = muxAnimatedWebp(frames, { width: 321, height: 181, fps: 30, loop: 0 });
    const chunks = parseTopChunks(out);
    expect(chunks.map((c) => c.fourCC)).toEqual(["VP8X", "ANIM", ...Array(30).fill("ANMF")]);
    // Animation bit (0x02) set, alpha bit (0x10) clear.
    expect(chunks[0].data[0]).toBe(0x02);
    expect(readUInt24LE(chunks[0].data, 4) + 1).toBe(321);
    expect(readUInt24LE(chunks[0].data, 7) + 1).toBe(181);
    expect(chunks[1].data.readUInt16LE(4)).toBe(0);
    const durations = chunks.slice(2).map((c) => readUInt24LE(c.data, 12));
    expect(durations.reduce((a, b) => a + b, 0)).toBe(1000);
    expect(chunks[2].data[15]).toBe(0x03);
    expect(chunks[2].data.subarray(16, 20).toString("ascii")).toBe("VP8 ");
  });

  it("sets the VP8X alpha flag when any frame carries ALPH or VP8L alpha", () => {
    const withAlph = makeWebp([["ALPH", Buffer.from([0, 1])], ["VP8 ", Buffer.from([1, 2, 3, 4])]]);
    const out1 = muxAnimatedWebp([withAlph], { width: 64, height: 64, fps: 10, loop: 2 });
    const chunks1 = parseTopChunks(out1);
    expect(chunks1[0].data[0]).toBe(0x12);
    expect(chunks1[1].data.readUInt16LE(4)).toBe(2);

    // VP8L signature 0x2f + 4-byte header with alpha bit (byte 4 bit 4 = 0x10).
    const withVp8lAlpha = makeWebp([["VP8L", Buffer.from([0x2f, 0, 0, 0, 0x10, 0])]]);
    const chunks2 = parseTopChunks(muxAnimatedWebp([withVp8lAlpha], { width: 16, height: 16, fps: 10 }));
    expect(chunks2[0].data[0]).toBe(0x12);
  });

  it("rejects empty frames, invalid dimensions, invalid loop counts, and non-WebP buffers", () => {
    const valid = makeWebp([["VP8 ", Buffer.from([1, 2, 3, 4])]]);
    expect(() => muxAnimatedWebp([], { width: 10, height: 10, fps: 10 })).toThrow("at least one frame");
    expect(() => muxAnimatedWebp([valid], { width: 0, height: 10, fps: 10 })).toThrow("dimensions");
    expect(() => muxAnimatedWebp([valid], { width: 16384, height: 10, fps: 10 })).toThrow("dimensions");
    expect(() => muxAnimatedWebp([valid], { width: 10, height: 10, fps: 10, loop: -1 })).toThrow("loop");
    expect(() => muxAnimatedWebp([Buffer.from("not a webp")], { width: 10, height: 10, fps: 10 })).toThrow("WebP");
  });
});
