import type { StageNode } from "../dom/node.ts";
import { tweenLength } from "../dom/style-names.ts";
import { nodeOf } from "../dom/surface.ts";
import type { Length } from "../values.ts";
import { VectorPart } from "../vector/part.ts";

interface PropTween {
  r(progress: number, data: unknown): void;
  d: unknown;
  _next: PropTween | null;
}

interface LengthTween {
  mixed: { node: StageNode; from: Length; to: Length } | null;
  _pt: PropTween | null;
  _props: string[];
  add(target: unknown, name: string, start: "get", end: unknown, index: number, targets: unknown[]): void;
}

interface PluginHost {
  registerPlugin(plugin: object): void;
}

const LENGTHS = ["x", "y", "width", "height", "top", "right", "bottom", "left", "marginTop", "marginRight", "marginBottom", "marginLeft"];
const PLAIN = /^-?[\d.]+(e-?\d+)?(px)?$/;

const mixedLengths = (target: unknown, name: string, value: unknown): LengthTween["mixed"] => {
  const node = nodeOf(target);
  if (!node || typeof value === "function" || /^[+\-*/]=/.test(String(value))) return null;
  const current = (node as unknown as Record<string, string | number>)[name]!;
  if (current === "auto" || value === "auto" || (PLAIN.test(String(current)) && PLAIN.test(String(value)))) return null;
  return { node, from: node.length(current), to: node.length(value as string) };
};

export const registerLengthTweens = (gsap: PluginHost): void => {
  gsap.registerPlugin({
    name: "clearProps",
    priority: -10,
    init(this: { cleared: StageNode | null; names: unknown }, target: unknown, names: unknown) {
      Object.assign(this, { cleared: nodeOf(target), names });
    },
    render(progress: number, { cleared, names }: { cleared: StageNode | null; names: unknown }) {
      if (progress === 1) cleared?.clearProps(names);
    },
  });
  gsap.registerPlugin({ name: "force3D", init() {}, render() {} });
  for (const name of ["svgOrigin", "transformOrigin"] as const) {
    gsap.registerPlugin({
      name,
      init(this: LengthTween, target: unknown, value: unknown, _: unknown, index: number, targets: unknown[]) {
        const chosen = typeof value === "function" ? value.call(target, index, target, targets) : value;
        if (target instanceof VectorPart) target[name] = String(chosen);
        else this.add(target, "transformOrigin", "get", chosen, index, targets);
        this._props.push(name);
      },
      render(progress: number, { _pt }: LengthTween) {
        for (let tween = _pt; tween; tween = tween._next) tween.r(progress, tween.d);
      },
    });
  }
  for (const name of LENGTHS) {
    gsap.registerPlugin({
      name,
      init(this: LengthTween, target: unknown, value: unknown, _: unknown, index: number, targets: unknown[]) {
        this.mixed = mixedLengths(target, name, value);
        if (!this.mixed) this.add(target, name, "get", value, index, targets);
        this._props.push(name);
      },
      render(progress: number, { mixed, _pt }: LengthTween) {
        for (let tween = _pt; tween; tween = tween._next) tween.r(progress, tween.d);
        if (!mixed) return;
        const { node, from, to } = mixed;
        const mix = (a: number, b: number) => a + (b - a) * progress;
        (node as unknown as Record<string, string | number>)[name] = tweenLength({ px: mix(from.px, to.px), percent: mix(from.percent, to.percent) });
      },
    });
  }
};
