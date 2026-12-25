# Architecture

Sceneloom has no browser inside. It reads HTML, keeps its own small DOM, calculates layout, and draws with Skia.

```
index.html -> scene/ -> dom/ + css/ -> page/ (scripts) -> motion/ -> layout/ -> paint/ -> FFmpeg
```

## One render

1. `render.ts` starts the workers and reads the project with `project.ts`.
2. `fonts/` downloads the fonts that are missing.
3. Each worker opens a stage (`stage.ts`): it builds the DOM, runs the scripts of the scene and finds the timelines.
4. For each frame the stage moves the timelines, sends `hf-seek`, animates CSS, calculates layout and draws.
5. Workers write pixels to shared memory. `render.ts` puts the frames in order and sends them to FFmpeg.
6. `sound/` prepares the audio tracks and FFmpeg mixes them.

## Folders in `src`

| Folder | Job |
|---|---|
| `scene/` | Read HTML files, clips, fonts and sounds of a project |
| `css/` | Parse CSS, match rules, calculate values |
| `dom/` | Elements, text and canvas as scripts see them |
| `page/` | Browser globals: `window`, `fetch`, modules, GSAP plugins |
| `motion/` | Timelines, CSS keyframes, motion blur |
| `layout/` | Block, inline, flex, grid and table layout |
| `geometry/` | Matrices, transforms and paths |
| `paint/` | Draw boxes, text, images, filters and masks |
| `vector/` | Inline SVG |
| `media/` | Video decoding, FFmpeg output, WebGL, WebGPU, effects |
| `sound/` | Volume curves and sound effects |
| `fonts/` | Find and download fonts |

## Two kinds of workers

`pool.ts` chooses one of them:

- `worker.ts` is a thread. It draws 2D scenes.
- `node-worker.ts` is a separate Node.js process. It draws scenes with modules, WebGL, WebGPU, color grading or data loading. It returns pixels through standard output, so scene logs go to standard error.

`gl` and `webgpu` are large native packages. `native.ts` installs them in `~/.sceneloom/packages` when a scene needs them for the first time.

## Decisions

- **Main libraries:** Skia (`@napi-rs/canvas`) for drawing, Taffy for flex and grid, Pretext for line breaking, css-tree for CSS.
- **Built package:** Node.js does not run `.ts` files inside `node_modules`, so the npm package contains JavaScript from `bun run build`.
- **HyperFrames code:** `vendor/hyperframes-effects` is the original effect code in one bundle, so effects match. The rest of the engine is separate code.
