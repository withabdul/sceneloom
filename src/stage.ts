import { type Canvas, createCanvas, ImageData } from "@napi-rs/canvas";
import vm from "node:vm";
import { StageNode } from "./dom/node.ts";
import { facadeOf, nodeOf, refreshSurfaces } from "./dom/surface.ts";
import { SceneError } from "./errors.ts";
import { registerFace } from "./fonts/faces.ts";
import { matrixOf } from "./geometry/transform.ts";
import { prepareLayout } from "./layout/layout.ts";
import { openEffects } from "./media/effects.ts";
import { createVideoFrames } from "./media/video-frames.ts";
import { animate } from "./motion/apply.ts";
import { advanceTo, installFilmClock, pause, runFrames, seedRandom, setupTimersDone, turn, wallClock } from "./motion/film-clock.ts";
import { createExposure, poseOf, samplesFor, type Shutter, shutterOf } from "./motion/motion-blur.ts";
import { seekTimeline, timelineOf } from "./motion/timelines.ts";
import { registerLengthTweens } from "./motion/tween.ts";
import { notice } from "./notices.ts";
import { createDocument, exposed } from "./page/document.ts";
import { globals } from "./page/globals.ts";
import { createPageHelpers } from "./page/helpers.ts";
import { connectHost } from "./page/host.ts";
import { createStageLayout } from "./page/layout-state.ts";
import { createLottie } from "./page/lottie.ts";
import { loadPictures } from "./page/pictures.ts";
import { loadPlugin } from "./page/plugins.ts";
import { libraryWaits } from "./page/readiness.ts";
import { scopeTo } from "./page/scene-scope.ts";
import { attachStaticMedia } from "./page/static-media.ts";
import { createStills } from "./page/stills.ts";
import { createWindow } from "./page/window.ts";
import { paintNode } from "./paint/node.ts";
import { isVisibleAt, localTime } from "./paint/timing.ts";
import type { Composition, Project, SceneScript } from "./project.ts";
import { locate } from "./scene/files.ts";
import { createVectorRefresh } from "./vector/refresh.ts";

export interface ScriptRunner {
  run(script: SceneScript): Promise<void>;
  settle(): Promise<void>;
}

export interface Stage {
  canvas: Canvas;
  length: number;
  draw(time: number): Promise<void>;
  close(): void;
}

const ENDLESS = 1e6;
const PRIME_TIME = 0.001;

const rejectUnsupportedTweens = (): void => {
  const warn = console.warn;
  console.warn = (...parts: unknown[]) => {
    const message = parts.join(" ");
    if (/^(Invalid property|GSAP target)/.test(message)) notice(`gsap: ${message.replace(/\s*Missing plugin.*|\. https.*/, "")}`);
    else warn(...parts);
  };
};

export const openStage = async (project: Project, createRunner?: () => Promise<ScriptRunner>): Promise<Stage> => {
  for (const font of project.fonts) if (!registerFace(font)) throw new SceneError(font.file, "cannot load this font");
  const [pictures] = await Promise.all([loadPictures(project), prepareLayout()]);
  const stills = createStills(project, pictures);
  await stills.prepare();

  installFilmClock();
  const view = createWindow(project);
  const helpers = createPageHelpers(project, nodeOf);
  globals.__hyperframes = helpers.api;
  const select = createDocument(project, view);
  let clock = -1;
  const followsUpdates = [project.main, ...project.scenes.values()].some(({ scripts }) => scripts.some(({ code }) => /\bonUpdate\b/.test(code ?? "")));
  const layout = createStageLayout(project);
  const refreshVectors = createVectorRefresh(project.root);
  const stage = connectHost({ project, pictures, stills, layout, select, refreshVectors, clock: () => clock });
  attachStaticMedia(project, pictures);
  layout.ensure();

  const { gsap } = await import("gsap/gsap-core");
  gsap.defaults({ lazy: false });
  gsap.ticker.sleep();
  registerLengthTweens(gsap);
  globals.gsap = gsap;
  rejectUnsupportedTweens();
  const runner = project.needsNode ? await createRunner?.() : undefined;

  const lottie = createLottie((reference) => locate(project.directory, "index.html", reference));
  Object.assign(globals, { __hfAnime: [], __hfLottie: [], DotLottie: lottie.DotLottie });
  const followLottie = (time: number): void => {
    for (const item of lottie.items) {
      let start = 0;
      for (let node: StageNode | null = item.node; node; node = node.parent) if (node.compositionId && node.timing) start += node.timing.start;
      item.follow(Math.max(0, time - start));
    }
  };

  const videos = createVideoFrames(project);

  const runScoped = ({ code, source }: SceneScript, root: StageNode): void => {
    const scope = scopeTo(facadeOf(root) as StageNode, document, globals.gsap ?? gsap);
    vm.runInThisContext(`(function(document, gsap){${code}\n})`, { filename: source }).call(globalThis, scope.document, scope.gsap);
  };

  const run = async (script: SceneScript, owner: StageNode | null): Promise<void> => {
    if (script.kind === "lottie") Object.assign(globals, { lottie: lottie.library, bodymovin: lottie.library });
    else if (script.kind === "gsap") await loadPlugin(gsap, script.code!, script.source);
    else if (script.kind !== "classic") {
      if (!runner) throw new SceneError(script.source, "this script needs the Node renderer");
      await runner.run(script);
    } else if (script.code === null) return;
    else if (owner) runScoped(script, owner);
    else vm.runInThisContext(script.code, { filename: script.source });
  };

  const waitFor = async (work: Promise<unknown>, time: number): Promise<void> => {
    let done = false;
    const finish = () => void (done = true);
    work.then(finish, finish);
    const began = wallClock();
    while (!done && wallClock() - began < 180_000) {
      await pause(2);
      await stage.firePaints();
      if (wallClock() - began > 30) runFrames(time * 1000);
    }
    if (!done) throw new SceneError("scene", "the scene did not become ready within 3 minutes");
    await work;
  };

  const mounted = new Set<Composition>();
  const mount = async (composition: Composition, time: number): Promise<void> => {
    if (mounted.has(composition)) return;
    mounted.add(composition);
    if (composition !== project.main) seedRandom([...(composition.id ?? "")].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 1e6, 1));
    globals.__hyperframes = { ...globals.__hyperframes, getVariables: () => ({ ...composition.variables }) };
    const deferred = composition.scripts.filter(({ kind }) => kind === "module");
    Object.assign(document, { currentScript: { closest: () => exposed(composition.root), parentElement: exposed(composition.root), parentNode: exposed(composition.root), src: "", dataset: {}, getAttribute: () => null } });
    for (const script of [...composition.scripts.filter(({ kind }) => kind !== "module"), ...deferred]) await run(script, composition === project.main || /^(https?:)?\/\/|\.js$/.test(script.source) ? null : composition.root);
    await runner?.settle();
    await pause(1);
    await setupTimersDone();
    await stage.firePaints();
    await waitFor(Promise.all([...helpers.waits(), ...Object.values(globals.__hf.buildReady), ...libraryWaits(globalThis as unknown as Record<string, unknown>)]), time);
    if (time < PRIME_TIME) seekTimeline(timelineOf(composition), PRIME_TIME);
  };
  const seek = async (node: StageNode, time: number): Promise<void> => {
    if (!isVisibleAt(node, time)) return;
    const inner = localTime(node, time);
    const scene = project.scenes.get(node);
    if (scene) {
      if (!mounted.has(scene)) await mount(scene, inner);
      seekTimeline(timelineOf(scene), inner);
    } else if (node.compositionId && node !== project.root) seekTimeline(globals.__timelines[node.compositionId], inner);
    for (const child of node.nodes) await seek(child, inner);
  };

  await mount(project.main, 0);
  const effects = openEffects(project);
  const canvas = createCanvas(project.width, project.height);
  const context = canvas.getContext("2d");
  const length = timelineOf(project.main)?.duration?.() ?? NaN;
  const paint = (time: number): void => {
    context.fillStyle = project.background;
    context.fillRect(0, 0, project.width, project.height);
    if (project.body?.css.backgroundImage.length) paintNode(context, project.body, time);
    const { body } = project;
    if (body && body.css.transform !== "none") {
      context.save();
      context.transform(...matrixOf(body));
      paintNode(context, project.root, time);
      context.restore();
    } else paintNode(context, project.root, time);
  };
  const drawSharp = async (time: number): Promise<void> => {
    const before = Math.max(0, time - 1 / project.fps);
    if (followsUpdates && Math.abs(clock - before) > 1e-6) {
      seekTimeline(globals.__timelines[project.main.id], before);
      await seek(project.root, before);
    }
    clock = time;
    seedRandom(time * 1000);
    seekTimeline(globals.__timelines[project.main.id], time);
    await seek(project.root, time);
    if (StageNode.videos) await videos.refresh(project.root, time);
    globals.__hf.seek?.(time);
    for (const item of globals.__hfAnime) item.seek?.(time * 1000);
    const waiting: Promise<unknown>[] = [];
    view.emit("hf-seek", { time, waitUntil: (promise: Promise<unknown>) => waiting.push(promise) });
    if (helpers.hasSources()) waiting.push(helpers.drawSources(time));
    if (waiting.length) await waitFor(Promise.all(waiting), time);
    else {
      await turn();
      await stage.firePaints();
    }
    advanceTo(time * 1000);
    await runner?.settle();
    await stage.firePaints();
    animate(project.root, time, project.keyframes);
    layout.ensure();
    await stage.settleImages();
    layout.ensure();
    if (StageNode.vectors.size) await refreshVectors();
    await refreshSurfaces();
    if (StageNode.videos) await videos.refresh(project.root, time);
    followLottie(time);
    if (effects) {
      await effects.paint(time);
      layout.ensure();
      await refreshSurfaces();
    }
    if (globals.__hf_page_composite_pending) {
      await globals.__hf_page_composite_prepare?.();
      layout.ensure();
      if (StageNode.vectors.size) await refreshVectors();
      await globals.__hf_page_composite_resolve?.();
      layout.ensure();
      await refreshSurfaces();
    }
    paint(time);
    if (stills.wanted.size && (await stills.loadWanted())) paint(time);
  };
  const shutter = shutterOf(project.root, project.fps);
  const exposure = shutter ? createExposure(project.width * project.height * 4) : null;
  const drawBlurred = async (time: number, { open, length: opened }: Shutter): Promise<void> => {
    const poseAt = async (moment: number) => {
      await drawSharp(Math.max(0, moment));
      return poseOf(project.root);
    };
    const samples = samplesFor(shutter!, await poseAt(time + open), await poseAt(time + open + opened));
    if (samples === 1) return drawSharp(time);
    for (let index = 0; index < samples; index++) {
      await drawSharp(Math.max(0, time + open + (opened * (index + 0.5)) / samples));
      exposure!.add(canvas.data());
    }
    context.putImageData(new ImageData(exposure!.develop(), project.width, project.height), 0, 0);
  };
  return {
    canvas,
    length: length < ENDLESS ? length : NaN,
    draw: (time) => (shutter ? drawBlurred(time, shutter) : drawSharp(time)),
    close() {
      videos.close();
    },
  };
};
