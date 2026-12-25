import type { Canvas, Image } from "@napi-rs/canvas";
import type { Element } from "domhandler";
import type { ComputedStyle, Declaration, Pseudo } from "../css/types.ts";
import { SceneError } from "../errors.ts";
import { clientRect, cornerPoints } from "../geometry/bounds.ts";
import { transformPoint } from "../geometry/matrix.ts";
import { pause } from "../motion/film-clock.ts";
import type { LottiePlayer } from "../page/lottie.ts";
import { type FormText, formTextOf } from "./form-text.ts";
import { host } from "./host.ts";
import type { StageNode } from "./node.ts";
import type { Box, Sheet, StageChild, TextRun, Timing, Vector, VideoClip } from "./types.ts";

const FORM_TAGS = /^(input|textarea|select)$/;

export abstract class NodeBase {
  abstract get css(): ComputedStyle;
  abstract set css(value: ComputedStyle);
  abstract setAttribute(name: string, value: unknown): void;

  readonly element: Element;
  readonly source: string;
  sheet: Sheet;
  contents: StageChild[] = [];
  anonymous: StageNode[] = [];
  fragments: { x: number; y: number; width: number; height: number }[] = [];
  parent: StageNode | null = null;
  ancestor: ComputedStyle | null = null;
  pinned: { before: Declaration[]; after: Declaration[] } | null = null;
  timing: Timing | null = null;
  compositionId: string | null = null;
  box: Box = { x: 0, y: 0, width: 0, height: 0 };
  offset = { x: 0, y: 0 };
  runs: TextRun[] = [];
  image: Image | null = null;
  vector: Vector | null = null;
  snapshot: Canvas | null = null;
  spill = 0;
  static videos = 0;
  #video: VideoClip | null = null;
  get video(): VideoClip | null { return this.#video; }

  set video(clip: VideoClip | null) {
    if (clip && !this.#video) NodeBase.videos++;
    this.#video = clip;
  }

  moment = 0;
  players: LottiePlayer[] = [];
  pseudo: Pseudo | null = null;
  before: StageNode | null = null;
  after: StageNode | null = null;
  attached = false;
  #canvas: Canvas | null = null;

  constructor(element: Element, source: string, sheet: Sheet) {
    this.element = element;
    this.source = source;
    this.sheet = sheet;
  }

  fail(message: string): never {
    throw new SceneError(this.source, `${message} on <${this.tag}${this.id ? ` id="${this.id}"` : ""}>`);
  }

  get tag(): string {
    return this.element.name;
  }

  get tagName(): string {
    return this.tag.toUpperCase();
  }

  get id(): string {
    return this.element.attribs.id ?? "";
  }

  set id(value: string) {
    this.setAttribute("id", value);
  }

  get elements(): StageNode[] {
    return this.contents.filter((child): child is StageNode => typeof child !== "string");
  }

  get formText(): FormText | null {
    return FORM_TAGS.test(this.tag) ? formTextOf(this as unknown as StageNode) : null;
  }

  get flow(): StageChild[] {
    const written = this.formText;
    if (written) return [written.text];
    return this.before || this.after ? [this.before, ...this.contents, this.after].filter((child) => child !== null) : this.contents;
  }

  get nodes(): StageNode[] {
    return this.flow.filter((child): child is StageNode => typeof child !== "string");
  }

  get canvas(): Canvas | null {
    if (this.tag !== "canvas") return null;
    this.#canvas ??= host.createCanvas(Number(this.element.attribs.width ?? 300), Number(this.element.attribs.height ?? 150), this as unknown as StageNode);
    return this.#canvas;
  }

  get naturalSize(): { width: number; height: number } | null {
    if (this.tag === "canvas") return this.#canvas ?? { width: Number(this.element.attribs.width ?? 300), height: Number(this.element.attribs.height ?? 150) };
    if (this.vector) return this.vector;
    if (this.video) return this.video.info;
    return this.image ? { width: this.image.width, height: this.image.height } : null;
  }

  link(child: StageChild): void {
    if (typeof child !== "string") child.parent = this as unknown as StageNode;
    this.contents.push(child);
  }

  loading = false;
  get complete(): boolean { return !this.loading; }
  get naturalWidth(): number { return this.image?.width ?? this.vector?.width ?? 0; }
  get naturalHeight(): number { return this.image?.height ?? this.vector?.height ?? 0; }
  async decode(): Promise<void> { while (this.loading) await pause(1); }
  get videoWidth(): number { return this.video?.info.width ?? 0; }
  get videoHeight(): number { return this.video?.info.height ?? 0; }
  get readyState(): number { return this.video ? 4 : 0; }
  get duration(): number { return this.video?.info.duration ?? NaN; }
  get currentTime(): number { return this.moment; }

  set currentTime(value: number) {
    if (!this.video || this.timing) return;
    this.moment = Number(value) || 0;
    queueMicrotask(() => this.dispatchEvent({ type: "seeked" }));
  }

  get paused(): boolean { return true; }
  async play(): Promise<void> {}
  pause(): void {}
  load(): void {}
  #link(): URL | null { return URL.parse(this.element.attribs.href ?? "", (globalThis as { location?: { href?: string } }).location?.href); }
  get href(): string { return this.element.attribs.href === undefined ? "" : (this.#link()?.href ?? this.element.attribs.href); }
  set href(value: string) { this.setAttribute("href", value); }
  get protocol(): string { return this.#link()?.protocol ?? ""; }
  get hostname(): string { return this.#link()?.hostname ?? ""; }
  get port(): string { return this.#link()?.port ?? ""; }
  get pathname(): string { return this.#link()?.pathname ?? ""; }
  get src(): string { return this.element.attribs.src ?? ""; }
  set src(value: string) { this.setAttribute("src", value); }
  readonly #listeners = new Map<string, Map<Function, boolean>>();

  dispatchEvent(event: { type: string; target?: unknown }): boolean {
    const target = host.facadeOf(this as unknown as StageNode) as unknown as Record<string, unknown>;
    if (!event.target) Object.assign(event, { target, currentTarget: target });
    for (const [listener, once] of [...(this.#listeners.get(event.type) ?? [])]) {
      if (once) this.removeEventListener(event.type, listener);
      listener.call(target, event);
    }
    const handler = target[`on${event.type}`];
    if (typeof handler === "function") handler.call(target, event);
    return true;
  }

  checkVisibility(): boolean {
    for (let node: StageNode | null = this as unknown as StageNode; node; node = node.parent) if (node.css.display === "none") return false;
    return this.css.visibility !== "hidden" && this.css.opacity !== 0;
  }

  requestPaint(): void { host.requestPaint(this as unknown as StageNode); }
  focus(): void {}
  blur(): void {}
  click(): void {}
  get nodeName(): string { return this.tagName; }
  get nodeType(): number { return 1; }
  get localName(): string { return this.tag; }
  get namespaceURI(): string { return this.tag === "svg" ? "http://www.w3.org/2000/svg" : "http://www.w3.org/1999/xhtml"; }
  get ownerDocument(): unknown { return document; }

  getCTM() {
    const { width, height } = this.box;
    const [x = 0, y = 0, wide = width, tall = height] = (this.element.attribs.viewBox ?? "").split(/[\s,]+/).filter(Boolean).map(Number);
    const scale = Math.min(width / wide, height / tall) || 1;
    return { a: scale, b: 0, c: 0, d: scale, e: (width - wide * scale) / 2 - x * scale, f: (height - tall * scale) / 2 - y * scale };
  }

  createSVGPoint() {
    const point = { x: 0, y: 0, matrixTransform: ({ a, b, c, d, e, f }: Record<string, number>) => ({ x: a! * point.x + c! * point.y + e!, y: b! * point.x + d! * point.y + f! }) };
    return point;
  }

  get scrollWidth(): number {
    host.ensureLayout();
    return Math.max(this.box.width, ...this.runs.map((run) => run.x + run.width), ...this.nodes.map((node) => node.box.x + node.box.width));
  }

  get scrollHeight(): number {
    host.ensureLayout();
    return Math.max(this.box.height, ...this.runs.map((run) => run.baseline + run.descent), ...this.nodes.map((node) => node.box.y + node.box.height));
  }

  get offsetParent(): unknown { return host.facadeOf(this.#anchor()); }
  inlineBox: { x: number; y: number; width: number; height: number } | null = null;

  #extent(): { x: number; y: number; width: number; height: number } {
    host.ensureLayout();
    return this.inlineBox ?? this.box;
  }

  #offset(axis: "x" | "y"): number {
    let distance = this.#extent()[axis] + this.offset[axis];
    for (let node = this.parent; node && node !== this.#anchor(); node = node.parent) distance += node.box[axis] + node.offset[axis];
    return distance;
  }

  #anchor(): StageNode | null {
    let node = this.parent;
    while (node?.parent && node.css.position === "static" && node.css.transform === "none") node = node.parent;
    return node;
  }

  get offsetWidth(): number { return this.#extent().width; }
  get offsetHeight(): number { return this.#extent().height; }
  get clientWidth(): number { return this.offsetWidth; }
  get clientHeight(): number { return this.offsetHeight; }
  get offsetLeft(): number { return this.#offset("x"); }
  get offsetTop(): number { return this.#offset("y"); }

  getBoundingClientRect() {
    host.ensureLayout();
    const own = this.inlineBox ?? { x: 0, y: 0, width: this.box.width, height: this.box.height };
    let corners = cornerPoints({ left: own.x, top: own.y, right: own.x + own.width, bottom: own.y + own.height });
    for (let node: StageNode | null = this as unknown as StageNode; node; node = node.parent) {
      if (node.inlineBox) continue;
      const matrix = host.matrixOf(node);
      corners = corners.map(([x, y]) => transformPoint(matrix, x, y));
    }
    return clientRect(corners);
  }
  getClientRects() { return [this.getBoundingClientRect()]; }

  addEventListener(type: string, listener: Function, options?: boolean | { once?: boolean }): void {
    const known = this.#listeners.get(type) ?? new Map<Function, boolean>();
    if (listener) this.#listeners.set(type, known.set(listener, typeof options === "object" && options.once === true));
  }

  removeEventListener(type: string, listener: Function): void { this.#listeners.get(type)?.delete(listener); }
}
