import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { initProject } from "./init";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe("initProject", () => {
  it("safely escapes special characters in the project folder name", async () => {
    const parent = await mkdtemp(path.join(os.tmpdir(), "smashcut-init-"));
    dirs.push(parent);
    const weird = path.join(parent, 'my "demo" $& video');
    await initProject(weird);
    const timeline = await readFile(path.join(weird, "timeline.ts"), "utf8");
    expect(timeline).toContain('title: "my \\"demo\\" $& video"');
  });
});
