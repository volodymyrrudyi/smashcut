# smashcut guide

The full reference. For an overview and quick start, see the [README](../README.md).

- [Writing a timeline](#writing-a-timeline)
- [Audio](#audio)
- [Voiceovers](#voiceovers)
- [The dev preview](#the-dev-preview)
- [Videos outside a project](#videos-outside-a-project)
- [How rendering works](#how-rendering-works)

## Writing a timeline

```ts
import { defineVideo, series, group, solid, image, video, text, react, fade, slide, asset, kf } from "@smashcut/core";

export default defineVideo({
  size: [1920, 1080],
  fps: 30,
  layers: [
    series([                                   // clips back to back
      image(asset("hero.png"), { duration: 3, scale: kf([[0, 1], [3, 1.1]]) }),
      fade(0.5),                               // overlaps neighbours by 0.5s
      video(asset("demo.mp4"), { trim: [2, 6] }),  // 4s of footage, with its audio
      fade(0.5),
      react(MyComponent, { title: "Hi" }, { duration: 4 }),
    ]),
    text("overlay", { at: 1, duration: 2, position: "bottom", enter: "fade-up", exit: "fade" }),
  ],
});
```

- **Nodes:** `solid`, `image`, `video`, `text`, `react`, `group` (stacked layers), `series` (sequential with
  transitions), `framed` / `pip` (window chrome), `subtitles`, `decor.*` (overlays), `three` (from `@smashcut/three`).
- **Timing:** `at` / `duration` in seconds. A node without a duration fills its parent. Series items need one.
- **Animation:** any of `x`, `y`, `scale`, `rotate`, `opacity` (and `text`, `color`) accept a value or `(t) => value`.
  Helpers: `kf(points, easing)`, `interpolate(...)`, `spring(t, opts)`.
- **Effects:** `enter` / `exit`: `fade`, `fade-up`, `fade-down`, `zoom`, `slide-left`, `slide-right`, `wipe`.
- **Transitions:** `fade` (crossfade), `dip` (out to the background, then in: never two shots at once), `slide`,
  `wipe`, `zoom` with `{ direction, easing }`.
- **Footage:** `video(asset("clip.mp4"), opts)` takes `trim: [start, end?]`, `playbackRate`, `loop`, `volume`, `muted`,
  plus the same `fit` / `width` / `height` / `radius` as `image`. Without a `duration` it lasts as long as the trimmed
  source. Past the end it holds the last frame (or wraps with `loop`). Its audio is mixed in at the clip's position
  and crossfades over series transitions. `radius` also takes a CSS string (`"0 0 16px 16px"`).
  `examples/footage` is a tour of a small made-up task board (`examples/footage/site/index.html`) cut from a screen
  recording that `examples/footage/capture.ts` makes with Playwright on virtual time
  (`npx tsx examples/footage/capture.ts`). It trims, plays one slice at 2× and loops another.
- **Frames:** `framed(node | nodes, { chrome, width, height, viewport, url, title, theme, radius, shadow, border })`
  draws `browser` (default), `window`, `phone` or `none` chrome around its children, in `light` or `dark`. `width` ≤ 1 is
  a fraction of the parent. With `viewport: [w, h]` (or `"parent"`), children lay out at that size and are scaled into
  the frame, so a full scene fits unchanged. Inside a frame, `useClip().width/height` and slide distances follow the
  viewport. `pip(node, { corner, size, margin, ...frame options })` is a corner-anchored frame that shows a full-size
  scene (`viewport: "parent"`) on a plain rounded card by default. See `examples/frames`.
- **Subtitles:** `subtitles(srtOrVtt, { preset, from, style, highlight })` takes SRT or WebVTT text (import a file
  with `import srt from "./assets/talk.srt?raw"`) or parsed cues (`parseSubtitles`).
  - Presets: `clean` (outlined), `boxed` (a box per line, the default), `bold` (big uppercase social captions),
    `highlight` (bold with the spoken word highlighted).
  - Word timing comes from VTT inline timestamps (`<00:00:01.200>word`), or is estimated from word length.
  - `from` is the file time shown at the clip's start. Without a `duration` the clip lasts until the last cue.
    Styling tags, voices, NOTE / STYLE blocks and cue settings are ignored. See `examples/subtitles`.
- **Decorations:** `decor.vignette({ strength, size, color })`, `decor.watermark({ src | text, corner, size, alpha })`,
  `decor.border({ width, color, radius })` and `decor.grain({ amount, size, animated, seed })` are full-frame
  overlays. Add them as the last layers, or inside a group / frame to decorate only that. Grain is seeded per frame,
  so it animates but renders identically every time. See `examples/decor`.
- **three.js:** `three(setup, { background, fov, ...node props })` from `@smashcut/three`.
  - `setup({ THREE, scene, camera, renderer, width, height, texture })` builds the scene once. It may be async;
    `texture(url)` loads through `delayRender`. It returns `(t) => void`, which poses the scene for each frame.
  - Animate only from `t`: identical frames render identically, so parallel chunks match.
  - The canvas follows `--scale`, and WebGL works in headless Chromium. See `examples/three`.
- **Typing:** `typing("PO-58221", { at: 1.2, cps: 13, seed: 2, caret: "|" })` is a human-paced keystroke schedule
  (seeded jitter, pauses at word boundaries, finger-aware rhythm: alternating hands are fast, same-finger pairs slow). Pass `entry.text` to `text()`, or call `entry.text(useClip())`
  and `entry.focused(t.local)` in a React field. Chain fields with `{ at: previous.end + 0.8 }`.
  `typos: [{ at, wrong, notice }]` types `wrong` at index `at` (plus `notice` more characters), pauses, backspaces
  it and retypes. The backspaces are real `BACKSPACE` keystrokes with their own key sound. For a mistake nobody
  catches, just type the wrong text. Its sound is
  `sfx.keys(entry, { at: clipStart, switch: "clicky" })` (see Audio).
- **Camera:** `zoomTo({ x, y, scale }, { at, duration, hold })` zooms a group in on a frame-pixel point and back out.
  `camera([[t, { x, y, scale }], ...])` keyframes several shots (zoom, pan, pull out). Spread either into the group's
  props. `examples/typing` covers field entry (four switches, a corrected typo) with and without camera moves, and
  `examples/frames` zooms into a screenshot.
- **React:** components read time with `useClip()` from `@smashcut/runtime` and must be pure with respect to the frame.
  Wrap async loading in `delayRender(promise)` so the renderer waits for it.

## Audio

Music and effects are synthesised in code. There are no samples and no licensing, and every seed renders the same
output every time. (Spoken narration comes from a text-to-speech provider: see [Voiceovers](#voiceovers). Your own
files play with `sample(asset("take.wav"), { at })`.) There are four music styles:
- `groove()`: upbeat and warm, with strummed guitar, a bouncing bass and kick / clap / shaker. No bells or chimes.
  The default choice for product videos.
- `ambient()`: a quiet background bed (slow pads, sub bass, a rare glassy note).
- `modern()`: FM plucks and bells, warm pads, sub bass, soft drums, reverb and echo. A foreground track.
- `chiptune()`: NES-style square/triangle/noise, for retro videos.

Each seed is its own song. It picks the key, a verse and a chorus progression from a library of about thirty, and
the strumming, bass and melody patterns, so use a different seed for every video (and leave `key` out unless you
need one). Same seed, same track, always.

To pick the chords yourself, pass `progression`: Roman numerals, one chord per bar (per two bars in `ambient()`),
e.g. `groove({ progression: "I IV V" })` for the classic three chords, `"I V vi IV"`, `"i VI III VII"` in a minor
key, or `"blues"` for the twelve-bar blues. Separate them with spaces, commas or dashes. Numerals count from the
key's own scale; uppercase is a major chord and lowercase minor, so `V` in a minor key is the raised dominant and
`iv` in a major key the borrowed minor four. `b` / `#` move the root (`bVII`, `bVI`), and `°`, `sus2`, `sus4`, `7`,
`maj7` change the chord. Unless `bars` is set, the loop is a whole number of passes of the progression.

```ts
import { modern, music, sfx } from "@smashcut/core";

defineVideo({
  // ...
  audio: [
    music(modern({ seed: 3, mood: "bright", key: "C major" }), { volume: 0.8, fadeOut: 1.5 }),
    sfx.swoosh({ at: 1.65, length: 0.9 }),
    sfx.tap({ at: 3.6, freq: 1046.5 }),
    sfx.tick({ at: 7.05 }),
    sfx.riser({ at: 6.7, length: 1 }), // peaks at 7.7
    sfx.bell({ at: 8.3 }),
  ],
});
```

- `groove({ seed, key, progression, bpm, bars, intensity })` is an upbeat pop/indie groove (112 bpm, one chord per
  bar; a verse and a chorus progression in 8 bars, the chorus strummed differently).
  - Instruments: a strummed, partly palm-muted guitar (Karplus-Strong plucked strings, so no bells), a bouncing
    octave bass, kick, shaker, a clap backbeat, 16th hats and short warm saw stabs.
  - `intensity` (0..1, constant or `[seconds, level]` keyframes) builds it. At 0, one strum per beat over a held
    bass. Around 0.4 the busy strum pattern, kick, shaker and bouncing bass come in. Near 1 the claps, hats and
    stabs join. The layers crossfade, so it can drop out and come back. See `examples/launch` and `examples/social`.
  - `end: seconds` gives the music a real ending instead of a fade. It snaps to the nearest bar line
    (`grooveBar(bpm)` is one bar in seconds), stops the band and lands on a held home chord that rings out. Leave
    ~2.5 s after it.
- `ambient({ seed, mood, key, progression, bpm, bars })` is a background bed: slow two-bar add9 / sus pad chords with long fades, a
  sustained sub bass and an occasional glassy note far back in the reverb. It has no melody, arpeggio or drums, and
  everything above ~5 kHz is rolled off so keys, clicks and voices sit on top. Moods: `air` (default), `pulse` (adds a
  quiet muted pluck and a soft kick). Use it with `duck`.
  - `intensity: [[seconds, 0..1], ...]` (or a constant) makes one track build and release with the story, with
    the same key, tempo and chords throughout. At 0 it's the calm bed. Around 0.4 a muted pulse, a soft kick and
    a shaker come in. Near 1 there's a driving 16th-note arpeggio, four-on-the-floor kick, hats, a backbeat, a
    moving bass and a brighter pad, and the low-pass opens up. The layers crossfade, so a fast drop from 1 to 0
    makes a clean "release". See `examples/three`.
- `music(src, { duck: 0.5 })` (any `sound` clip): dips the clip by up to that fraction while other sounds (effects,
  keys, footage audio) play, with a fast attack and a ~0.4 s release, like a sidechain. It's what keeps a bed under
  the action.
- Loudness: the exported soundtrack is normalised to `defineVideo({ loudness })`, default -16 LUFS. That's one gain
  for the whole mix, with peaks kept under -1.5 dBFS (AAC overshoots slightly). `loudness: false` keeps the raw mix.
- `modern({ seed, mood, key, progression, bpm, bars })` is a generated loop: 7th-chord pads, sub bass, an FM pluck arpeggio through a
  dotted-eighth echo, a bell motif, and soft drums with sidechain pump. Moods: `bright`, `calm`, `driving`.
- `chiptune({ seed, mood, key, progression, bpm, bars })` is the 8-bit equivalent. Moods: `upbeat`, `chill`, `epic`.
- `sfx`:
  - `pluck`, `strum` (a major-chord "done"), `thud` (a dull "something's wrong"): plucked strings that match
    `groove()`, with no bells.
  - `tap`, `tick`, `bell`, `swoosh`, `riser`: soft and reverb-tailed, matching `modern` / `ambient`.
  - `blip`, `click`, `pop`, `chime`, `whoosh`: 8-bit.
- `sfx.keys(entry, { at, switch, volume, seed })` synthesises a Cherry MX-style board (ABS caps, steel plate) for a
  `typing()` entry. Each key has a bottom-out and a top-out clack built from keycap, plate, case and spring resonances.
  Every key keeps its own timbre, and each press depends on the touch-typing finger that makes it: force,
  brightness, off-centre wobble and hold time. Space and enter rattle. Switches: `clicky` (MX Blue), `tactile`
  (MX Brown, default), `linear` (MX Red), `membrane` (laptop). `keyboardSound(keystrokes)` is the raw source, and
  `keyInfo(char)` gives a key's hand, finger, row and pan.
- Building blocks for your own sounds: `stringNote` (plucked string), `fmNote`, `padNote`, `bassNote`, drums, `reverb`, `delay`, `biquad`,
  `withReverb`, `pattern()`.
- `smashcut audio <dir>` exports the mixed soundtrack as WAV. `smashcut render` muxes it into the MP4 (AAC), and `smashcut dev`
  plays it in sync.

## Voiceovers

`voice()` adds a spoken line from a text-to-speech provider. ElevenLabs is the first (and default) provider.

```ts
import { ambient, defineVideo, music, sfx, subtitles, text, voice } from "@smashcut/core";

const intro = voice("Meet smashcut. Videos you write in code.", { at: 0.5, voice: "Sarah" });
const outro = voice("Try it today.", { at: intro.end + 1, voice: "Sarah", settings: { speed: 1.05 } });

export default defineVideo({
  size: [1920, 1080],
  duration: outro.end + 1.5,
  layers: [
    // ...
    text("in code", { at: intro.word("code").start }),
    subtitles([...intro.cues, ...outro.cues], { preset: "highlight" }),
  ],
  audio: [intro, outro, sfx.tick({ at: intro.word("smashcut").start }), music(ambient(), { duck: 0.6 })],
});
```

- **Generating.** Each line is generated once, the first time `smashcut dev`, `render`, `still`, `sheet` or `audio`
  sees it, and stored in `voiceovers/` next to `timeline.ts`: the audio plus a JSON file with the request and when
  each word is spoken. **Commit `voiceovers/`.** Renders then work offline and in CI with no API key, a line is
  only paid for when it changes, and everyone hears the same take. Changing the text, voice, model, provider or
  settings makes a new take. `smashcut voiceover <dir>` generates missing lines without rendering, and lists the
  takes nothing uses any more; `--prune` deletes them.
- **API key.** Set `ELEVENLABS_API_KEY` in the environment, or put `ELEVENLABS_API_KEY=...` in the video folder's
  `.env` (new folders ignore `.env` in git). `smashcut voices <dir>` lists the voices on your account.
- **Before a line is generated** it is silent and its timings are estimated, so the preview still works. `smashcut
  dev` generates it in the background and reloads when it lands; `smashcut inspect` never generates and says
  how many lines are pending.
- **Options:** `voice` (a voice name such as "Sarah", or a voice id; required), `provider` (default
  `"elevenlabs"`), `model` (ElevenLabs default `eleven_multilingual_v2`), `settings` (passed to the provider:
  for ElevenLabs `stability`, `similarity_boost`, `style`, `speed`, `use_speaker_boost` and `clone_strength` go in
  its voice settings, anything else such as `seed` or `language_code` goes in the request), plus the usual sound
  options `at`, `volume`, `fadeIn`, `fadeOut`, `duration` and `label`.
- **Timing for the rest of the video.** A line is a sound clip with extra fields:
  - `.end` is `at + duration`, for starting the next line or cutting the scene.
  - `.words` lists every spoken word with timeline seconds.
  - `.word("code", nth?)` is one word (ignoring case and punctuation), for cueing a cut, an effect or a caption
    on the beat.
  - `.cues` are captions split at sentences, pauses and ~42 characters, in timeline seconds. Put `subtitles(...)`
    at the top level (not inside a scene that starts later), or set its `from` to match.
- **Music under the voice.** `music(..., { duck: 0.6 })` dips the music while the voice speaks.
- **Example.** `examples/voiceover` builds every scene, title, effect and caption from three lines. Its
  `.gitignore` keeps the generated audio out of the repo, so it needs a key the first time you run it.
- **Providers.** Takes record the provider, the resolved voice id and the model, so you can always tell where a
  file came from. Switching provider needs a voice from the new provider, and makes new takes. Adding one
  means implementing `VoiceProvider` in `packages/cli/src/voice/` (synthesise text into audio and word timings,
  list voices) and registering it in `PROVIDERS`.

## The dev preview

`smashcut dev` shows a timeline under the player:
- **Rows:** the mixed soundtrack's waveform, every visual clip as a bar in a collapsible tree (layers, series
  scenes, groups, frames), subtitle cues with their text, and a row per kind of sound (music, keys, tick, …,
  from the clip's `label`; `sfx.*` and `music()` set it).
- **Navigation:** click or drag anywhere to seek, ⌘/Ctrl-scroll or −/+/Fit to zoom. Click a bar for its details
  (times in seconds and frames, transitions, text, source, props, volume, …).
- **Names:** give a clip an `id` to name it in the timeline; unnamed groups list what they contain.

To point at something you don't like, press **N** at that moment, type the note and press Enter. Notes appear as
markers and are saved to `.smashcut/notes.json` in the video folder. Each note has its time, frame, and what was on
screen and audible at that instant (clip paths, the caption, the sounds playing), so it can be acted on without
reopening the preview.

## Videos outside a project

A video folder can live anywhere. Made with an installed `smashcut init`, it's a small npm package that depends on
smashcut. Made from this repo, it needs no `node_modules`: `@smashcut/*` and React resolve from the repo, and
`tsconfig.json` points editors at its sources. To use the repo's CLI everywhere, add a shell alias:

```sh
alias smashcut="node /path/to/smashcut/packages/cli/bin/smashcut.js"
smashcut init ~/videos/launch     # timeline.ts, lib/Title.tsx, assets/, .gitignore, tsconfig.json
smashcut dev ~/videos/launch
```

`smashcut init` refuses to write into a folder that isn't empty.

## How rendering works

- `@smashcut/core`: a pure data model. Builders produce a node tree. `resolveComposition` turns it into absolute
  frame ranges, and `clipVisual` computes per-frame transforms, effects and transitions.
- `@smashcut/runtime`: a React renderer in the browser. It exposes `window.__smashcut.seek(frame)`, which renders a
  frame and resolves once images, fonts and `delayRender` handles are ready. Render mode makes
  `Date.now`, `performance.now` and `Math.random` deterministic per frame. The shims are installed before
  `timeline.ts` loads. Use explicit `rng(seed)` generators for persistent initial state (including React
  state, memoized particles and three.js setup): their seeds must not depend on the frame where a clip
  first mounts. `Math.random()` is supported for pure frame calculations, not persistent initialization.
  Components must calculate poses from the supplied time rather than accumulate state across frames.
- `smashcut` (the CLI): serves the project through Vite and drives headless Chromium (Playwright). For MP4 it
  screenshots each frame and pipes the PNGs into ffmpeg (H.264), splits the frame range across parallel browsers,
  and concatenates the chunks. For animated GIF (`--format gif` or `-o out.gif`) it runs a two-pass
  `palettegen`/`paletteuse` pipeline, and for animated WebP (`--format webp` or `-o out.webp`) it uses ffmpeg's
  `libwebp_anim` or falls back to Chromium's built-in WebP encoder with a RIFF container muxer. Both support
  `--loop` (`0` = forever, `1` = play once), `--quality` (WebP, 0..100), `--fps`, `--scale`, `--from`/`--to`, and
  transparent backgrounds (`background: "transparent"`).
- Footage is never seeked in a `<video>` element. The CLI probes each file with ffprobe, extracts its frames as
  JPEGs at the render frame rate into `.smashcut/footage/`, and decodes its audio to PCM. Stills, sheets and frame
  ranges prepare only the source indices they need, including trims, looping, speed changes and parent cutoffs.
  Preview playback caches one-second batches on demand. The cache stores frames at source resolution so camera
  moves and `--scale` keep their detail. The runtime shows the cached frame for each timeline frame, so footage
  stays frame-exact and safe to render in parallel. Metadata-only inspection does not decode footage frames.
- Soundtrack export mixes once in the browser, transfers at most 32,768 stereo samples per chunk, writes PCM
  incrementally to WAV, and releases the browser mix before loudness normalization. Synthesis and decoded source
  audio still use buffers proportional to duration. Measurements and reproduction commands are in
  [the performance notes](performance/README.md).

### Media cache maintenance

`smashcut cache <dir>` reports generated-media cache entries and bytes; add `--json` for a machine-readable report.
`smashcut cache <dir> --prune` removes entries for replaced or deleted source files, obsolete cache formats, and
interrupted extraction files older than 24 hours. Fresh entries and recent temporary jobs are kept. Assets,
voiceover takes and render output are never pruned. Stop previews and renders before pruning their project cache.
