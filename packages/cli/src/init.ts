import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ENV_TYPES, FROM_NPM, VERSION, monorepoTypePaths } from "./paths";

/** The agent skill that ships with the CLI, copied into every video folder. */
const SKILL = fileURLToPath(new URL("../skills/smashcut/SKILL.md", import.meta.url));

/** Short instructions for coding agents (Codex, Cursor, Claude Code, …); the skill has the full guide. */
function agents(): string {
  const cli = FROM_NPM ? "npx smashcut" : "smashcut";
  return `# Notes for coding agents

This folder is a [smashcut](https://getsmashcut.dev) video. \`timeline.ts\` describes it, \`assets/\` holds its files
and \`lib/\` its React components. The full guide is in \`.claude/skills/smashcut/SKILL.md\`.

- After every change, check it: \`${cli} inspect .\` lists every clip, caption and sound with its times, and
  \`${cli} sheet .\` writes \`out/<name>-sheet.png\`, frames labelled with their times. Open the sheet and look.
- One full-size frame: \`${cli} still . --frame 120\`. The final video: \`${cli} render .\` → \`out/<name>.mp4\`.
- Don't start \`${cli} dev\` yourself: it's a server for a person to watch. Their review notes are in
  \`.smashcut/notes.json\`.
- Animate only from time (\`(t) => …\` props or \`useClip()\`): no timers, CSS animations or \`Date.now()\`. Wrap
  async loading in \`delayRender\`, use \`rng(seed)\` for randomness, and reference files with \`asset("name")\`.
`;
}

const TIMELINE = `import { defineVideo, fade, group, modern, music, react, series, sfx, solid, spring, text } from "@smashcut/core";
import { Title } from "./lib/Title";

// Timing is in seconds. Run \`smashcut dev .\` to preview, \`smashcut render .\` to make an MP4.
export default defineVideo({
  size: [1920, 1080],
  fps: 30,
  background: "#0f172a",
  layers: [
    series([
      group(
        [
          solid("#0f172a"),
          react(Title, { title: "__NAME__", subtitle: "made with smashcut" }),
        ],
        { duration: 3 },
      ),
      fade(0.6),
      group(
        [
          solid("#1e293b"),
          text("Edit timeline.ts to get started", {
            style: { fontSize: 72, fontWeight: 700 },
            scale: (t) => spring(t, { from: 0.9, damping: 14 }),
            enter: "fade-up",
          }),
        ],
        { duration: 3 },
      ),
    ]),
  ],
  audio: [
    // A new seed for every video: each seed picks its own key, chords, patterns and melody.
    music(modern({ seed: __SEED__, mood: "bright" }), { volume: 0.7, fadeOut: 1.2 }),
    sfx.swoosh({ at: 2.3, length: 0.8 }),
  ],
});
`;

const TITLE = `import { spring } from "@smashcut/core";
import { useClip } from "@smashcut/runtime";

/** Any React component can be a clip. Read time with useClip(), never with timers. */
export function Title({ title, subtitle }: { title: string; subtitle: string }) {
  const t = useClip();
  const rise = spring(t, { damping: 14 });
  return (
    <div style={{ textAlign: "center", color: "#fff", fontFamily: "Inter, system-ui, sans-serif" }}>
      <div style={{ fontSize: 140, fontWeight: 800, letterSpacing: -4, transform: \`translateY(\${(1 - rise) * 60}px)\`, opacity: rise }}>
        {title}
      </div>
      <div style={{ fontSize: 44, color: "#94a3b8", opacity: spring(t, { delay: 0.4 }) }}>{subtitle}</div>
    </div>
  );
}
`;

const GITIGNORE = `.smashcut/
out/
.env
${FROM_NPM ? "node_modules/\n" : ""}`;

/** Installed from npm, a video folder is a small npm package that depends on smashcut. */
function packageJson(name: string): string {
  const pkg = {
    name: name.toLowerCase().replace(/[^a-z0-9-]+/g, "-"),
    private: true,
    type: "module",
    scripts: { dev: "smashcut dev .", still: "smashcut still .", render: "smashcut render ." },
    devDependencies: {
      "@smashcut/core": `^${VERSION}`,
      "@smashcut/runtime": `^${VERSION}`,
      "@types/react": "^19.3.0",
      "@types/react-dom": "^19.3.0",
      smashcut: `^${VERSION}`,
    },
  };
  return JSON.stringify(pkg, null, 2) + "\n";
}

function tsconfig(): string {
  return (
    JSON.stringify(
      {
        compilerOptions: {
          target: "ES2022",
          module: "ESNext",
          moduleResolution: "Bundler",
          jsx: "react-jsx",
          lib: ["ES2022", "DOM", "DOM.Iterable"],
          strict: true,
          noEmit: true,
          skipLibCheck: true,
          isolatedModules: true,
          allowImportingTsExtensions: true,
          types: [],
          // In the monorepo, editor types come from its sources; installed, they come from node_modules.
          ...(FROM_NPM ? {} : { paths: monorepoTypePaths() }),
        },
        include: ["timeline.ts", "lib", FROM_NPM ? "smashcut-env.d.ts" : ENV_TYPES],
      },
      null,
      2,
    ) + "\n"
  );
}

/** Scaffold a video folder. Refuses to touch a folder that already has files in it. */
export async function initProject(dir: string): Promise<string[]> {
  const root = path.resolve(dir);
  if (existsSync(root) && (await readdir(root)).some((f) => f !== ".DS_Store" && f !== ".git")) {
    throw new Error(`${root} is not empty`);
  }
  const name = path.basename(root);
  const files: Record<string, string> = {
    "timeline.ts": TIMELINE.replace('"__NAME__"', () => JSON.stringify(name)).replace("__SEED__", () => String(1 + Math.floor(Math.random() * 9999))),
    "lib/Title.tsx": TITLE,
    "assets/.gitkeep": "",
    ".gitignore": GITIGNORE,
    "tsconfig.json": tsconfig(),
    "AGENTS.md": agents(),
    "CLAUDE.md": "@AGENTS.md\n",
    ".claude/skills/smashcut/SKILL.md": await readFile(SKILL, "utf8"),
  };
  if (FROM_NPM) {
    files["package.json"] = packageJson(name);
    files["smashcut-env.d.ts"] = await readFile(ENV_TYPES, "utf8");
  }
  for (const [file, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), content);
  }
  return Object.keys(files);
}
