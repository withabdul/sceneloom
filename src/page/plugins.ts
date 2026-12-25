import { SceneError } from "../errors.ts";
import { notice } from "../notices.ts";
import { createFlip } from "./flip.ts";

interface Gsap {
  registerPlugin(...plugins: object[]): void;
}

type Styled = { style: Record<string, unknown> };

const getStyleSaver = (target: Styled, properties = "") => {
  const saved = new Map<string, unknown>();
  const save = (name: string) => void (saved.has(name) || saved.set(name, target.style[name]));
  properties.split(",").filter(Boolean).forEach(save);
  return {
    save,
    revert: () => saved.forEach((value, name) => (target.style[name] = value)),
  };
};

const PLAIN = new Set(["SplitText", "Flip"]);

const INTERACTIVE = /^(ScrollTrigger|ScrollToPlugin|ScrollSmoother|Draggable|InertiaPlugin|Observer|GSDevTools|MotionPathHelper)$/;
const silent = (name: string) => ({ name: name.replace(/Plugin$/, "").replace(/^./, (letter) => letter.toLowerCase()), init: () => false, register() {}, create: () => null, defaults() {}, refresh() {} });

const LOADERS: Record<string, (gsap: never) => Promise<Record<string, unknown>>> = {
  CustomEase: () => import("gsap/CustomEase"),
  CustomBounce: async () => ({ ...(await import("gsap/CustomEase")), ...(await import("gsap/CustomBounce")) }),
  CustomWiggle: async () => ({ ...(await import("gsap/CustomEase")), ...(await import("gsap/CustomWiggle")) }),
  EasePack: () => import("gsap/EasePack"),
  TextPlugin: () => import("gsap/TextPlugin"),
  SplitText: async () => ({ SplitText: (await import("./split-text.ts")).SplitText }),
  DrawSVGPlugin: () => import("gsap/DrawSVGPlugin"),
  MorphSVGPlugin: () => import("gsap/MorphSVGPlugin"),
  MotionPathPlugin: () => import("gsap/MotionPathPlugin"),
  Physics2DPlugin: () => import("gsap/Physics2DPlugin"),
  PhysicsPropsPlugin: () => import("gsap/PhysicsPropsPlugin"),
  ScrambleTextPlugin: () => import("gsap/ScrambleTextPlugin"),
  Flip: async (gsap) => ({ Flip: createFlip(gsap) }),
};

export const loadPlugin = async (gsap: Gsap, name: string, source: string): Promise<void> => {
  if (INTERACTIVE.test(name)) {
    notice(`${source}: GSAP ${name} follows a pointer or scrolling, so it does nothing in a video`);
    Object.assign(globalThis, { [name]: silent(name) });
    return;
  }
  const load = LOADERS[name];
  if (!load) throw new SceneError(source, `GSAP ${name} is not supported`);
  Object.assign((gsap as unknown as { core: object }).core, { getStyleSaver });
  for (const [key, value] of Object.entries(await load(gsap as never))) {
    if (key === "default" || key === "_default") continue;
    Object.assign(globalThis, { [key]: value });
    if (!PLAIN.has(key)) gsap.registerPlugin(value as object);
  }
};
