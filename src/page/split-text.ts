import { SceneError } from "../errors.ts";
import { createElement, StageNode } from "../dom/node.ts";
import type { StageChild } from "../dom/types.ts";
import { nodeOf } from "../dom/surface.ts";

interface Options {
  type?: string;
  tag?: string;
  mask?: string;
  linesClass?: string;
  wordsClass?: string;
  charsClass?: string;
  onSplit?: (split: SplitText) => unknown;
}

type Kind = "lines" | "words" | "chars";

const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const targetsOf = (target: unknown): StageNode[] => {
  if (typeof target === "string") return targetsOf([...document.querySelectorAll(target)]);
  const list = Array.isArray(target) ? target : [target];
  return list.map((item) => nodeOf(item) ?? (() => { throw new SceneError("SplitText", "the target was not found"); })());
};

export class SplitText {
  static create(target: unknown, options?: Options): SplitText {
    return new SplitText(target, options);
  }
  static register(): void {}

  readonly elements: StageNode[];
  readonly lines: StageNode[] = [];
  readonly words: StageNode[] = [];
  readonly chars: StageNode[] = [];
  readonly masks: StageNode[] = [];
  readonly isSplit = true;
  readonly #options: Options;
  readonly #kinds: Set<string>;
  readonly #originals = new Map<StageNode, StageChild[]>();

  constructor(target: unknown, options: Options = {}) {
    this.elements = targetsOf(target);
    this.#options = options;
    this.#kinds = new Set((options.type ?? options.mask ?? "chars,words,lines").split(/[\s,]+/).filter(Boolean));
    for (const element of this.elements) this.#split(element);
    options.onSplit?.(this);
  }

  #replace(node: StageNode, children: StageChild[]): void {
    for (const child of [...node.elements]) child.remove();
    node.textContent = "";
    node.append(...children);
  }

  #wrap(kind: Kind, children: StageChild[], source: StageNode, display: string): StageNode {
    const node = createElement(this.#options.tag ?? "div", source.source);
    const name = this.#options[`${kind}Class`];
    if (name && this.#kinds.has(kind)) node.className = name.replaceAll("++", String(this[kind].length + 1));
    node.writeStyle("display", display);
    node.writeStyle("position", "relative");
    node.append(...children);
    if (this.#kinds.has(kind)) this[kind].push(node);
    if (this.#options.mask !== kind) return node;
    const mask = createElement(this.#options.tag ?? "div", source.source);
    mask.writeStyle("display", display);
    mask.writeStyle("position", "relative");
    mask.writeStyle("overflow", "hidden");
    mask.append(node);
    this.masks.push(mask);
    return mask;
  }

  #pieces(node: StageNode): StageChild[] {
    return node.contents.flatMap((child): StageChild[] => {
      if (child instanceof StageNode) {
        if (child.css.display === "inline" && child.tag !== "br") this.#replace(child, this.#pieces(child));
        return [child];
      }
      return child.split(/(\s+)/).filter(Boolean).map((part) => {
        if (!part.trim()) return " ";
        const inner = this.#kinds.has("chars") || this.#options.mask === "chars" ? [...letters.segment(part)].map(({ segment }) => this.#wrap("chars", [segment], node, "inline-block")) : [part];
        return this.#wrap("words", inner, node, "inline-block");
      });
    });
  }

  #split(node: StageNode): void {
    this.#originals.set(node, [...node.contents]);
    this.#replace(node, this.#pieces(node));
    if (!this.#kinds.has("lines") && this.#options.mask !== "lines") return;
    void node.offsetHeight;
    const rows: { top: number; children: StageChild[] }[] = [];
    for (const child of [...node.contents]) {
      if (typeof child === "string") {
        rows.at(-1)?.children.push(child);
        continue;
      }
      if (child.tag === "br") continue;
      const tops = child.css.display === "inline" ? child.elements.map((word) => word.box.y + word.box.height) : [child.box.y + child.box.height];
      if (tops.some((top) => Math.abs(top - tops[0]!) > child.css.fontSize / 2)) child.fail("SplitText lines cannot split an inline element that wraps over two lines");
      const top = tops[0] ?? 0;
      const row = rows.at(-1);
      if (row && Math.abs(row.top - top) < node.css.fontSize / 2) row.children.push(child);
      else rows.push({ top, children: [child] });
    }
    this.#replace(node, rows.map(({ children }) => this.#wrap("lines", children, node, "block")));
  }

  revert(): this {
    for (const [node, children] of this.#originals) this.#replace(node, children);
    for (const list of [this.lines, this.words, this.chars, this.masks]) list.length = 0;
    return this;
  }
  split(options: Options): SplitText {
    this.revert();
    return new SplitText(this.elements, { ...this.#options, ...options });
  }
  kill(): void {}
}
