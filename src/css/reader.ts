import { isColor, unquote } from "./syntax.ts";
import type { Alignment, AnimationSpec, Border, ComputedStyle, Placement, Shadow, Size, Sides, Track, TrackEdge } from "./types.ts";
import { parseColor, parseLength, parseNumber, parseTime, splitTop, viewport, type Fail, type Length, type LengthContext } from "../values.ts";

export type Room = { width: number; height: number };

export const TIMING = /^(linear|ease|ease-in|ease-out|ease-in-out|step-start|step-end|cubic-bezier\(.*\)|steps\(.*\))$/;

const blankAnimation = (): AnimationSpec => ({ name: "", duration: 0, delay: 0, easing: "ease", iterations: 1, direction: "normal", fill: "none" });

export class ValueReader {
  readonly style: ComputedStyle;
  readonly value: string;
  readonly fail: Fail;
  readonly container: Room | undefined;
  readonly words: string[];
  readonly layers: string[];
  readonly #context: LengthContext;

  constructor(style: ComputedStyle, value: string, fail: Fail, container?: Room) {
    this.style = style;
    this.value = value;
    this.fail = fail;
    this.container = container;
    this.words = splitTop(value, " ");
    this.layers = splitTop(value, ",");
    this.#context = { fontSize: style.fontSize, viewport, container };
  }

  length(text: string = this.value): Length {
    const parsed = parseLength(text, this.#context, this.fail);
    const { zoom } = this.style;
    return zoom === 1 || /[\d.](em|ch|ex)$/.test(text) ? parsed : { px: parsed.px * zoom, percent: parsed.percent };
  }

  absolute(text: string = this.value): number {
    const parsed = this.length(text);
    return parsed.percent ? this.fail() : parsed.px;
  }

  number(text: string = this.value): number {
    return parseNumber(text, this.fail);
  }

  color(text: string = this.value): string {
    if (!isColor(text)) return this.fail();
    if (/^currentcolor$/i.test(text)) return this.style.color;
    return /^color-mix\(/i.test(text) ? this.#mixed(text) : text;
  }

  #mixed(text: string): string {
    const found = parseColor(text.replace(/\bcurrentcolor\b/gi, this.style.color));
    return found ? `rgba(${found.slice(0, 3).map((channel) => Math.max(0, Math.min(255, Math.round(channel)))).join(",")},${found[3]})` : this.fail();
  }

  choice<T extends string>(...options: T[]): T {
    return options.find((option) => option === this.value) ?? this.fail();
  }

  size(): Size {
    const { value } = this;
    if (value === "auto" || value === "max-content" || value === "min-content") return value;
    return value === "fit-content" ? "max-content" : this.length();
  }

  limit(): Length | null {
    return this.value === "none" || this.value === "auto" ? null : this.length();
  }

  optional(text: string = this.value): Length | null {
    return text === "auto" ? null : this.length(text);
  }

  sides<T>(parse: (text: string) => T): Sides<T> {
    if (this.words.length > 4) this.fail();
    const [top = "", right = top, bottom = top, left = right] = this.words;
    return { top: parse(top), right: parse(right), bottom: parse(bottom), left: parse(left) };
  }

  align(text: string = this.value): Alignment | null {
    if (text === "normal" || text === "auto") return null;
    const name = { left: "start", right: "end", "self-start": "start", "self-end": "end" }[text] ?? text;
    return /^(start|end|flex-start|flex-end|center|baseline|stretch|space-between|space-around|space-evenly)$/.test(name) ? (name as Alignment) : this.fail();
  }

  border(): Border {
    const parsed: Border = { width: 3, style: "none", color: null };
    for (const word of this.words) {
      if (/^(none|hidden|solid|dashed|dotted)$/.test(word)) parsed.style = word;
      else if (isColor(word)) parsed.color = this.color(word);
      else parsed.width = this.absolute(word);
    }
    return parsed;
  }

  shadows(): Shadow[] {
    if (this.value === "none") return [];
    return this.layers.map((layer) => {
      const shadow: Shadow = { x: 0, y: 0, blur: 0, spread: 0, color: this.style.color, inset: false };
      const numbers: number[] = [];
      for (const word of splitTop(layer, " ")) {
        if (word === "inset") shadow.inset = true;
        else if (isColor(word)) shadow.color = this.color(word);
        else numbers.push(this.absolute(word));
      }
      if (numbers.length < 2) this.fail();
      [shadow.x = 0, shadow.y = 0, shadow.blur = 0, shadow.spread = 0] = numbers;
      return shadow;
    });
  }

  #edge(text: string): TrackEdge {
    if (text === "auto" || text === "min-content" || text === "max-content") return text;
    const fraction = text.match(/^([\d.]+)fr$/);
    return fraction ? { fr: Number(fraction[1]) } : this.length(text);
  }

  #track(text: string): { min: TrackEdge; max: TrackEdge } {
    const bounds = text.match(/^minmax\((.*)\)$/);
    if (bounds) {
      const [min, max] = splitTop(bounds[1]!, ",");
      return { min: this.#edge(min ?? ""), max: this.#edge(max ?? "") };
    }
    const both = this.#edge(text);
    return typeof both === "object" && "fr" in both ? { min: "auto", max: both } : { min: both, max: both };
  }

  tracks(): Track[] {
    if (this.value === "none" || this.value === "auto") return [];
    return this.words.map((word) => {
      const repeated = word.match(/^repeat\((.*)\)$/);
      if (!repeated) return this.#track(word);
      const [count = "", pattern = ""] = splitTop(repeated[1]!, ",");
      return { repeat: count === "auto-fill" || count === "auto-fit" ? count : this.number(count), tracks: splitTop(pattern, " ").map((item) => this.#track(item)) };
    });
  }

  placement(text: string = this.value): Placement {
    if (text === "auto") return "auto";
    const span = text.match(/^span\s+(\d+)$/);
    if (span) return { span: Number(span[1]) };
    return /^-?\d+$/.test(text) ? { line: Number(text) } : this.fail();
  }

  placements(): [Placement, Placement] {
    const [start = "auto", end = "auto"] = splitTop(this.value, "/");
    return [this.placement(start), this.placement(end)];
  }

  animations(): AnimationSpec[] {
    if (this.value === "none") return [];
    return this.layers.map((layer) => {
      const spec = blankAnimation();
      let times = 0;
      for (const word of splitTop(layer, " ")) {
        if (/^[+-]?[\d.]+m?s$/.test(word)) spec[times++ ? "delay" : "duration"] = parseTime(word, this.fail);
        else if (TIMING.test(word)) spec.easing = word;
        else if (word === "infinite") spec.iterations = Infinity;
        else if (/^[\d.]+$/.test(word)) spec.iterations = Number(word);
        else if (/^(normal|reverse|alternate|alternate-reverse)$/.test(word)) spec.direction = word;
        else if (/^(none|forwards|backwards|both)$/.test(word)) spec.fill = word;
        else if (!/^(running|paused)$/.test(word)) spec.name = unquote(word);
      }
      return spec;
    });
  }

  eachAnimation(assign: (spec: AnimationSpec, text: string) => void, names = 0): void {
    const { style, layers } = this;
    while (style.animations.length < names) style.animations.push(blankAnimation());
    if (!style.animations.length) return;
    style.animations = style.animations.map((spec) => ({ ...spec }));
    style.animations.forEach((spec, index) => assign(spec, layers[index % layers.length]!));
  }
}
