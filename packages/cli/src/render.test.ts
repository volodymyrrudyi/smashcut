import { describe, expect, it } from "vitest";
import { resolveFormat, sheetFrames } from "./render";

describe("sheetFrames", () => {
  it("takes each frame from the middle of an equal slice", () => {
    expect(sheetFrames(120, 30, { count: 4 })).toEqual([15, 45, 75, 105]);
  });

  it("samples every N seconds from the start", () => {
    expect(sheetFrames(100, 30, { every: 1 })).toEqual([0, 30, 60, 90]);
  });

  it("never asks for more frames than the video has", () => {
    expect(sheetFrames(3, 30, { count: 12 })).toEqual([0, 1, 2]);
    expect(() => sheetFrames(30, 30, { every: 0 })).toThrow("--every");
  });
});


describe("invalid sheet options", () => {
  it.each([NaN, Infinity, 0, -1, 1.5])("rejects count %s", (count) => {
    expect(() => sheetFrames(120, 30, { count })).toThrow("count");
  });
  it.each([NaN, Infinity, 0, -1])("rejects interval %s", (every) => {
    expect(() => sheetFrames(120, 30, { every })).toThrow("every");
  });
});

describe("resolveFormat", () => {
  it("infers format from output extension and defaults to mp4", () => {
    expect(resolveFormat()).toBe("mp4");
    expect(resolveFormat("out/demo.mp4")).toBe("mp4");
    expect(resolveFormat("out/demo.gif")).toBe("gif");
    expect(resolveFormat("out/demo.WEBP")).toBe("webp");
    expect(resolveFormat(undefined, "gif")).toBe("gif");
    expect(resolveFormat("out/demo.gif", "gif")).toBe("gif");
  });

  it("rejects unknown formats, unsupported extensions and conflicting format/extension", () => {
    expect(() => resolveFormat(undefined, "avi")).toThrow("--format");
    expect(() => resolveFormat("out/demo.avi")).toThrow("Unsupported output extension");
    expect(() => resolveFormat("out/demo.mp4", "gif")).toThrow("conflicts");
  });
});
