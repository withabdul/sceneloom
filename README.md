# Sceneloom

Render HTML, CSS, Canvas, GSAP and Three.js scenes to MP4 **without a browser**. No Chromium, no Puppeteer: scenes are drawn with Skia and encoded with FFmpeg.

Sceneloom reads the [HyperFrames](https://github.com/heygen-com/hyperframes) project format. It is an independent project and is not affiliated with HeyGen.

## Quick start

You need Node.js 24 or newer, and [FFmpeg](https://ffmpeg.org/download.html) in your `PATH`.

```sh
npx sceneloom render my-video
bunx sceneloom render my-video
```

`my-video` is a folder with an `index.html`:

```html
<!doctype html>
<html>
  <head>
    <script src="https://cdn.jsdelivr.net/npm/gsap@3/dist/gsap.min.js"></script>
    <style>
      body { margin: 0 }
      #main { width: 1920px; height: 1080px; background: #10131a; display: grid; place-items: center }
      h1 { font: 700 160px Inter; color: #ffffff }
    </style>
  </head>
  <body>
    <div id="main" data-composition-id="main" data-width="1920" data-height="1080" data-start="0" data-duration="3">
      <h1>Hello</h1>
    </div>
    <script>
      const timeline = gsap.timeline({ paused: true });
      timeline.from("h1", { y: 80, opacity: 0, duration: 1, ease: "power3.out" });
      window.__timelines = { main: timeline };
    </script>
  </body>
</html>
```

## Commands

```sh
sceneloom render <project> [-o file.mp4] [--start s] [--end s] [--fps n] [--workers n]
sceneloom frame <project> <seconds> [-o file.png]
sceneloom preview <project> [--port n]
```

Every command also takes `--variables '{"title":"Hello"}'` or `--variables file.json`.

`preview` opens a timeline at `http://localhost:4300`. It shows the same frames that `render` writes, and reloads when a file changes. Keys: space (play), arrows (1 frame), shift+arrows (1 second).

| Flag | Use it for | Settings |
|---|---|---|
| `--quality` (default) | Masters, archives, further editing | CRF 13.5, no bitrate limit, audio peak -1 dB |
| `--publish` | Social media uploads | Up to about 14 Mbps at 1080p30, audio peak -1 dB |
| `--draft` | Quick checks | CRF 24, fastest preset |

### Linux servers

WebGL scenes may need a display. On a server without one, use a virtual display:

```sh
sudo apt install xvfb
xvfb-run -a npx sceneloom render my-video
```

2D scenes do not need this.

## What works

- **HyperFrames projects:** nested compositions, relative timing (`data-start="intro + 1"`), length from the timeline, variables, color grading, visual effect chains, sound effects and groups, motion blur
- **Layout:** block, inline, flex, grid, tables, floats, columns, lists, absolute positioning, vertical and right-to-left text
- **Drawing:** gradients, shadows, `filter`, `backdrop-filter`, `mask`, `clip-path`, `mix-blend-mode`, 2D and 3D transforms, inline SVG
- **Motion:** GSAP, CSS `@keyframes`, `@property`, Web Animations, SMIL
- **GSAP plugins:** CustomEase, CustomBounce, CustomWiggle, EasePack, TextPlugin, ScrambleText, SplitText, DrawSVG, MorphSVG, MotionPath, Physics2D, PhysicsProps, Flip (`getState`, `from`, `to`, `fit`)
- **Media:** images, GIF, video, audio, Lottie, local `<iframe>` pages
- **Canvas and 3D:** Canvas 2D, WebGL2, WebGPU, Three.js (always the version installed with Sceneloom)

## What does not work

- HDR video
- `mix-blend-mode` inside an `<svg>`, and CSS `mask` that points to an inline SVG
- `<iframe>` pages from the internet
- `window.__hyperframes.createFilmBridge`
- GSAP plugins that follow a pointer or scrolling (ScrollTrigger, Draggable and similar) are ignored

Other CSS that cannot be drawn gives a warning with the file name. Output is close to Chromium but not pixel-identical, so check a new kind of scene with `frame` first.

## Writing scenes

[docs/scenes.md](docs/scenes.md) has all attributes, variables, sound and 3D. The most important rules:

- A frame may depend only on its time, because several workers draw frames in any order. `Math.random()` always gives the same sequence.
- 3D scenes draw on the `hf-seek` event:

```js
window.addEventListener("hf-seek", (event) => {
  mesh.rotation.y = event.detail.time;
  renderer.render(scene, camera);
});
```

- Scenes run as code on your computer, with your permissions. Render only projects you trust. See [SECURITY.md](SECURITY.md).

## Downloads

Sceneloom downloads only what a scene uses, once, to `~/.sceneloom`:

- Google Fonts that are not on your computer, in the weights the scene needs
- Images, video, audio and scripts that the scene loads from the internet
- `gl` (about 17 MB) for WebGL scenes, and `webgpu` (about 140 MB) for WebGPU scenes

You can delete the folder at any time.

## Development

```sh
bun install
bun src/cli.ts render <project>
bun run test
bun run typecheck
bun run build
```

These tools need a HyperFrames checkout: `tools/compat.ts` draws its catalog, `tools/goldens.ts` compares with its reference videos, and `tools/effects.ts` rebuilds `vendor/hyperframes-effects`.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the rules, [docs/architecture.md](docs/architecture.md) for the design, and [CHANGELOG.md](CHANGELOG.md) for the changes.

## License

[Apache-2.0](LICENSE). `vendor/hyperframes-effects` comes from HyperFrames, also under Apache-2.0. GSAP is a dependency with [its own license](https://gsap.com/standard-license).
