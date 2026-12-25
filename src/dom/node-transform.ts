import { decompose, flatParts, type TransformParts } from "../geometry/transform.ts";
import { notice } from "../notices.ts";
import { type Length, parseLength, px, viewport, ZERO } from "../values.ts";
import { NodeBase } from "./node-base.ts";
import { tweenLength } from "./style-names.ts";
import type { Tweenable } from "./types.ts";

export abstract class TransformNode extends NodeBase {
  abstract get container(): { width: number; height: number } | undefined;
  abstract writeStyle(property: string, value: Tweenable | null | undefined): void;

  opacity = 1;
  filter = "none";
  transformOrigin = "50% 50%";
  parts: TransformParts = flatParts();
  baseTransform = "none";
  force3D: unknown = false;

  length(value: Tweenable): Length {
    if (typeof value === "number" || /^-?[\d.]+(e-?\d+)?$/.test(value)) return px(Number(value));
    if (value === "" || value === "none" || value === "auto") return ZERO;
    try {
      return parseLength(value, { fontSize: this.css.fontSize, viewport, container: this.container }, () => this.fail(`invalid length "${value}" ignored`));
    } catch (error) {
      notice((error as Error).message);
      return ZERO;
    }
  }

  readonly #percents = { x: 0, y: 0 };

  #along(axis: "x" | "y"): Tweenable {
    const { px, percent } = this.parts[axis];
    return tweenLength({ px, percent: percent - this.#percents[axis] });
  }

  #move(axis: "x" | "y", value: Tweenable): void {
    const { px, percent } = this.length(value);
    this.parts[axis] = { px, percent: percent + this.#percents[axis] };
  }

  #shift(axis: "x" | "y", value: number): void {
    const { px, percent } = this.parts[axis];
    this.parts[axis] = { px, percent: percent - this.#percents[axis] + Number(value) };
    this.#percents[axis] = Number(value);
  }

  get x(): Tweenable { return this.#along("x"); }
  set x(value: Tweenable) { this.#move("x", value); }
  get translateX(): Tweenable { return this.x; }
  set translateX(value: Tweenable) { this.x = value; }
  get translateY(): Tweenable { return this.y; }
  set translateY(value: Tweenable) { this.y = value; }
  get y(): Tweenable { return this.#along("y"); }
  set y(value: Tweenable) { this.#move("y", value); }
  get xPercent(): number { return this.#percents.x; }
  set xPercent(value: number) { this.#shift("x", value); }
  get yPercent(): number { return this.#percents.y; }
  set yPercent(value: number) { this.#shift("y", value); }
  get scaleX(): number { return this.parts.scaleX; }
  set scaleX(value: number) { this.parts.scaleX = Number(value); }
  get scaleY(): number { return this.parts.scaleY; }
  set scaleY(value: number) { this.parts.scaleY = Number(value); }
  get scale(): number { return this.parts.scaleX; }
  set scale(value: number) { this.parts.scaleX = this.parts.scaleY = Number(value); }
  get rotation(): number { return this.parts.rotation; }
  set rotation(value: Tweenable) { this.parts.rotation = parseFloat(String(value)) || 0; }
  get rotate(): number { return this.parts.rotation; }
  set rotate(value: Tweenable) { this.rotation = value; }
  get rotationZ(): number { return this.parts.rotation; }
  set rotationZ(value: Tweenable) { this.rotation = value; }
  get rotationX(): number { return this.parts.rotationX; }
  set rotationX(value: Tweenable) { this.parts.rotationX = parseFloat(String(value)) || 0; }
  get rotationY(): number { return this.parts.rotationY; }
  set rotationY(value: Tweenable) { this.parts.rotationY = parseFloat(String(value)) || 0; }
  get rotateX(): number { return this.parts.rotationX; }
  set rotateX(value: Tweenable) { this.rotationX = value; }
  get rotateY(): number { return this.parts.rotationY; }
  set rotateY(value: Tweenable) { this.rotationY = value; }
  get z(): number { return this.parts.z; }
  set z(value: Tweenable) { this.parts.z = parseFloat(String(value)) || 0; }
  get transformPerspective(): number { return this.parts.perspective; }
  set transformPerspective(value: Tweenable) { this.parts.perspective = parseFloat(String(value)) || 0; }
  get skewX(): number { return this.parts.skewX; }
  set skewX(value: Tweenable) { this.parts.skewX = parseFloat(String(value)) || 0; }
  get skewY(): number { return this.parts.skewY; }
  set skewY(value: Tweenable) { this.parts.skewY = parseFloat(String(value)) || 0; }
  get autoAlpha(): number { return this.css.visibility === "hidden" && this.opacity === 1 ? 0 : this.opacity; }

  set autoAlpha(value: number) {
    this.opacity = value;
    this.writeStyle("visibility", Number(value) ? "inherit" : "hidden");
  }

  get alpha(): number { return this.opacity; }
  set alpha(value: number) { this.opacity = value; }

  get transform(): string {
    const { x, y, z, rotation, rotationX, rotationY, perspective, scaleX, scaleY } = this.parts;
    const depth = `${perspective ? `perspective(${perspective}px) ` : ""}${z ? `translateZ(${z}px) ` : ""}`;
    const tilt = `${rotationY ? ` rotateY(${rotationY}deg)` : ""}${rotationX ? ` rotateX(${rotationX}deg)` : ""}`;
    return `${depth}translate(${x.percent ? `calc(${x.percent}% + ${x.px}px)` : `${x.px}px`}, ${y.percent ? `calc(${y.percent}% + ${y.px}px)` : `${y.px}px`}) rotate(${rotation}deg)${tilt} scale(${scaleX}, ${scaleY})`;
  }

  set transform(value: string) {
    let parts: TransformParts | null;
    try {
      parts = decompose(value, this.css.fontSize, () => this.fail(`invalid transform ignored: "${value}"`));
    } catch (error) {
      notice((error as Error).message);
      return;
    }
    this.parts = parts ?? flatParts();
    for (const axis of ["x", "y"] as const) this.#percents[axis] = this.parts[axis].percent === -50 && !this.parts[axis].px ? -50 : 0;
    this.baseTransform = parts ? "none" : value;
  }
}
