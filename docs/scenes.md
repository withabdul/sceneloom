# Writing scenes

A project is a folder with an `index.html`. One element in it is the main composition: it has `data-composition-id` and sets the size and the length of the video. `examples/hello` shows most of this page in two small files.

## Main composition

| Attribute | Meaning | Default |
|---|---|---|
| `data-composition-id` | Name of the composition, also the key in `window.__timelines` | required |
| `data-width`, `data-height` | Size in pixels | 1920, 1080 |
| `data-duration` | Length in seconds | The end of the last clip or timeline |
| `data-fps` | Frames per second | 30 |

## Clips

Any element with `data-start` is a clip. It is visible only during its time.

| Attribute | Meaning |
|---|---|
| `data-start` | Start in seconds, or relative to another clip: `intro` (when `#intro` ends), `intro + 0.5`, `intro - 0.5` |
| `data-duration` | Length in seconds |
| `data-end` | End in seconds, used when there is no `data-duration` |

## Animation

Register one paused GSAP timeline for each composition. Sceneloom moves it to the time of each frame.

```js
const timeline = gsap.timeline({ paused: true });
timeline.from("#title", { y: 80, opacity: 0, duration: 0.8 });
window.__timelines = window.__timelines || {};
window.__timelines.main = timeline;
```

CSS `@keyframes`, Web Animations and SMIL need no registration.

## Nested compositions

```html
<div id="ending" data-composition-id="card" data-composition-src="compositions/card.html"
     data-start="4" data-duration="2" data-variable-values='{"message":"Bye"}'></div>
```

Time inside the file starts at 0 when the clip starts. `data-playback-start` skips the beginning and `data-playback-rate` changes the speed.

## Variables

Declare variables on the `<html>` element. Change them with `--variables` on the command line, or with `data-variable-values` for a nested composition.

```html
<html data-composition-variables='[{"id":"title","type":"string","default":"Hello"}]'>
```

A variable can be used in four places:

- text: `<h1 data-var-text="title"></h1>`
- media address: `<img data-var-src="photo">`
- CSS: `color: var(--accent)`
- script: `window.__hyperframes.getVariables().title`

## Video and audio

```html
<video src="assets/clip.mp4" data-start="0" data-duration="5" data-media-start="2" muted></video>
<audio src="assets/song.mp3" data-start="0" data-volume="0.8" data-fade-in="1" data-fade-out="2"></audio>
```

| Attribute | Meaning |
|---|---|
| `data-media-start` | Where to start in the source file, in seconds |
| `data-playback-rate` | Speed, `1` is normal |
| `data-volume` | Volume, `1` is normal |
| `data-fade-in`, `data-fade-out` | Fade length in seconds |
| `data-automation` | Values that change over time |
| `data-fx-chain` | Sound effects |
| `data-audio-group` | The `id` of an `<hf-audio-group>` that is mixed as one sound |
| `data-hidden` | Leaves the sound out |

Automation points use the time in the clip. Targets are `volume`, `rate` and `fx.<id>.<parameter>`:

```html
<audio src="assets/song.mp3" data-start="0"
       data-automation='{"lanes":[{"target":"volume","points":[{"t":0,"v":1},{"t":3,"v":0.2}]}]}'></audio>
```

## Motion blur

Put `data-motion-blur="on"` on a composition. Optional: `data-motion-blur-shutter` (angle, default 240), `data-motion-blur-phase` and `data-motion-blur-samples` (2 to 64). Put `data-motion-blur="off"` on a child to keep it sharp. Each sample draws the frame again, so this is slow.

## Canvas, WebGL and Three.js

Draw when `hf-seek` arrives. If drawing needs time, give the promise to `waitUntil`:

```js
window.addEventListener("hf-seek", (event) => {
  event.detail.waitUntil(drawAt(event.detail.time));
});
```

Do not use `setTimeout` in that promise. Timers follow the video time, which does not move while a frame waits, so the render stops with an error after 3 minutes.

To load something before the first frame, register its promise:

```js
window.__hf.buildReady.model = loadModel();
```

`import * as THREE from "three"` works with an import map or a CDN address. Sceneloom always uses its own installed Three.js version.

## Rules for correct output

1. A frame may depend only on its time. Workers draw frames in any order, so do not count frames or keep state between them.
2. Do not use the wall clock to animate. Use GSAP, CSS animation or `event.detail.time`.
3. `Math.random()` gives the same sequence on every render.

## If something looks wrong

- Read the warnings. They name the file and the CSS that could not be drawn.
- Draw one frame: `sceneloom frame my-video 2.5`.
- Set `SCENELOOM_TRACE=1` to see the full stack of a script error.
- Compare with the list of [things that do not work](../README.md#what-does-not-work).
