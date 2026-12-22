import { readFile } from "node:fs/promises";
import type { Browser } from "playwright";

/** Maximum canvas dimension allowed by the WebP bitstream specification. */
export const MAX_WEBP_DIMENSION = 16_383;

interface ExtractedFrame {
  /** Concatenated RIFF sub-chunks (`[ALPH]` + `VP8 ` or `VP8L`), each padded to even length. */
  payload: Buffer;
  hasAlpha: boolean;
}

/** Extract the bitstream sub-chunks (`ALPH`, `VP8 `, `VP8L`) from a single-frame WebP container. */
function extractFrameChunks(webp: Buffer): ExtractedFrame {
  if (webp.length < 12 || webp.toString("ascii", 0, 4) !== "RIFF" || webp.toString("ascii", 8, 12) !== "WEBP") {
    throw new Error("Expected a valid WebP frame buffer");
  }
  const riffEnd = Math.min(webp.length, 8 + webp.readUInt32LE(4));
  const parts: Buffer[] = [];
  let hasAlpha = false;
  let hasImage = false;
  let pos = 12;
  while (pos + 8 <= riffEnd) {
    const fourCC = webp.toString("ascii", pos, pos + 4);
    const size = webp.readUInt32LE(pos + 4);
    const dataEnd = pos + 8 + size;
    if (dataEnd > riffEnd) throw new Error(`Truncated WebP chunk "${fourCC}"`);
    const paddedEnd = dataEnd + (size & 1);
    if (fourCC === "ALPH" || fourCC === "VP8 " || fourCC === "VP8L") {
      if (fourCC === "ALPH") hasAlpha = true;
      else hasImage = true;
      // VP8L bitstream header: byte 0 is signature 0x2f, bits 28 of bytes 1..4 (byte 4 bit 4) is alpha_is_used.
      if (fourCC === "VP8L" && size >= 5 && (webp[pos + 8 + 4] & 0x10) !== 0) hasAlpha = true;
      const slice = webp.subarray(pos, Math.min(paddedEnd, webp.length));
      parts.push(slice.length === paddedEnd - pos ? slice : Buffer.concat([slice, Buffer.alloc(1)]));
    }
    pos = paddedEnd;
  }
  if (!hasImage) throw new Error("WebP frame contains no VP8/VP8L image chunk");
  return { payload: Buffer.concat(parts), hasAlpha };
}

function writeUInt24LE(buf: Buffer, value: number, offset: number): void {
  buf[offset] = value & 0xff;
  buf[offset + 1] = (value >>> 8) & 0xff;
  buf[offset + 2] = (value >>> 16) & 0xff;
}

function chunk(fourCC: string, payload: Buffer): Buffer {
  const pad = payload.length & 1;
  const out = Buffer.alloc(8 + payload.length + pad);
  out.write(fourCC, 0, 4, "ascii");
  out.writeUInt32LE(payload.length, 4);
  payload.copy(out, 8);
  return out;
}

export interface AnimatedWebpOptions {
  width: number;
  height: number;
  fps: number;
  /** Play count: 0 = loop forever (default), 1..65535 = play N times. */
  loop?: number;
}

/**
 * Mux single-frame WebP buffers into an RFC 9649 animated WebP container (`VP8X` + `ANIM` + `ANMF`...).
 * Used automatically when FFmpeg is built without `libwebp_anim` (e.g. Homebrew FFmpeg on macOS).
 */
export function muxAnimatedWebp(frames: readonly Buffer[], opts: AnimatedWebpOptions): Buffer {
  if (!frames.length) throw new Error("Animated WebP requires at least one frame");
  const { width, height, fps } = opts;
  const loop = opts.loop ?? 0;
  if (!Number.isSafeInteger(width) || width < 1 || width > MAX_WEBP_DIMENSION ||
      !Number.isSafeInteger(height) || height < 1 || height > MAX_WEBP_DIMENSION) {
    throw new Error(`WebP dimensions must be integers in 1..${MAX_WEBP_DIMENSION}, got ${width}×${height}`);
  }
  if (!Number.isFinite(fps) || fps <= 0) throw new Error(`Invalid WebP fps: ${fps}`);
  if (!Number.isSafeInteger(loop) || loop < 0 || loop > 65535) throw new Error(`Invalid WebP loop count: ${loop}`);

  const extracted = frames.map(extractFrameChunks);
  const hasAlpha = extracted.some((f) => f.hasAlpha);

  // VP8X: extended file format header (animation + optional alpha).
  const vp8x = Buffer.alloc(10);
  vp8x[0] = 0x02 | (hasAlpha ? 0x10 : 0);
  writeUInt24LE(vp8x, width - 1, 4);
  writeUInt24LE(vp8x, height - 1, 7);

  // ANIM: transparent background (BGRA = 0) + 16-bit loop count.
  const anim = Buffer.alloc(6);
  anim.writeUInt16LE(loop, 4);

  const chunks: Buffer[] = [chunk("VP8X", vp8x), chunk("ANIM", anim)];
  for (let i = 0; i < extracted.length; i++) {
    // Cumulative rounding keeps total duration drift-free even at non-divisor frame rates like 30 or 24 fps.
    const durationMs = Math.max(1, Math.round(((i + 1) * 1000) / fps) - Math.round((i * 1000) / fps));
    const header = Buffer.alloc(16);
    writeUInt24LE(header, width - 1, 6);
    writeUInt24LE(header, height - 1, 9);
    writeUInt24LE(header, durationMs, 12);
    // Bit 0 = dispose to background, bit 1 = do not alpha-blend (each frame replaces the canvas cleanly).
    header[15] = 0x03;
    chunks.push(chunk("ANMF", Buffer.concat([header, extracted[i].payload])));
  }

  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write("RIFF", 0, 4, "ascii");
  header.writeUInt32LE(4 + body.length, 4);
  header.write("WEBP", 8, 4, "ascii");
  return Buffer.concat([header, body]);
}

/** Encode PNG frame files into single-frame WebP buffers via Chromium's built-in libwebp encoder. */
export async function encodeWebpFrames(
  browser: Browser,
  pngFiles: readonly string[],
  quality: number,
  signal?: AbortSignal,
): Promise<Buffer[]> {
  signal?.throwIfAborted();
  const page = await browser.newPage();
  const cancel = () => { void page.close().catch(() => {}); };
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    await page.setContent("<!doctype html>");
    const q = Math.max(0, Math.min(1, quality / 100));
    const out: Buffer[] = [];
    for (const file of pngFiles) {
      signal?.throwIfAborted();
      const pngBase64 = (await readFile(file)).toString("base64");
      const webpBase64 = await page.evaluate(async ({ pngBase64, q }) => {
        const res = await fetch(`data:image/png;base64,${pngBase64}`);
        const bitmap = await createImageBitmap(await res.blob());
        try {
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("2D canvas context unavailable");
          ctx.drawImage(bitmap, 0, 0);
          const blob = await canvas.convertToBlob({ type: "image/webp", quality: q });
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let binary = "";
          for (let i = 0; i < bytes.length; i += 0x8000) {
            binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          }
          return btoa(binary);
        } finally {
          bitmap.close();
        }
      }, { pngBase64, q });
      out.push(Buffer.from(webpBase64, "base64"));
    }
    return out;
  } finally {
    signal?.removeEventListener("abort", cancel);
    await page.close().catch(() => {});
  }
}
