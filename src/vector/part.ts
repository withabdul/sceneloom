import { createCanvas, Path2D } from "@napi-rs/canvas";
import serialize from "dom-serializer";
import { type ChildNode, Element, isTag, isText, Text } from "domhandler";
import { parseDocument } from "htmlparser2";
import { declarationsFor, matches, structureChanged, withScope } from "../css/match.ts";
import { parseFont } from "../css/syntax.ts";
import type { Declaration } from "../css/types.ts";
import { classListOf, datasetOf, eachInlineDeclaration } from "../dom/element-helpers.ts";
import { SceneError } from "../errors.ts";
import { faceFor } from "../fonts/faces.ts";
import { type Bounds, boundsOfPoints, clientRect, cornerPoints, union } from "../geometry/bounds.ts";
import { around, IDENTITY, type Matrix, multiply, rotation, skew, transformPoint } from "../geometry/matrix.ts";
import { linesOf, numbersIn, pointAt } from "../geometry/path.ts";
import { canvasColor, parseLength, POSITION_KEYWORDS, splitTop, viewport } from "../values.ts";
import { filterReference } from "./filters.ts";
import { shapePath } from "./shape-path.ts";
import { parseTransformList } from "./transform-list.ts";
import { detach, elementOf, insertInto, inside, partOf, partsIn, restyleParts, rootElementOf, roots, type VectorRoot } from "./tree.ts";

const PAINT = ["fill", "stroke", "strokeWidth", "strokeDashoffset", "strokeDasharray", "strokeOpacity", "fillOpacity", "stopColor", "stopOpacity", "color", "fontSize", "letterSpacing", "visibility", "display", "filter", "clipPath"] as const;
const DEFAULTS: Record<string, string> = { "stroke-dasharray": "none", "stroke-dashoffset": "0px", "stroke-miterlimit": "4", "stroke-linecap": "butt", "stroke-width": "1px", opacity: "1", "fill-opacity": "1", "stroke-opacity": "1", fill: "rgb(0, 0, 0)", stroke: "none", visibility: "visible", display: "inline" };
const HANDLED = /^(--|transform|transition|animation|will-change|pointer-events|transform-box|cursor|isolation|backface-visibility|translate$|rotate$|scale$|perspective|contain|user-select)/;
const measuring = createCanvas(1, 1).getContext("2d");
export const toKebab = (name: string): string => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

export class VectorPart {
  readonly element: Element;
  readonly nodeType = 1;
  readonly #own = new Map<string, string>();
  #x = 0;
  #y = 0;
  #xPercent = 0;
  #yPercent = 0;
  #rotation = 0;
  #skewX = 0;
  #skewY = 0;
  #scaleX = 1;
  #scaleY = 1;
  #moved = false;
  #originText: string | null = null;
  #svgOrigin: string | null = null;
  #styled: Map<string, string> | null = null;
  #variables: Map<string, string> | null = null;
  #variablesOwn = new Map<string, string>();
  #pivot: { key: string; point: [number, number] } | null = null;

  constructor(element: Element) {
    this.element = element;
  }

  get #root(): VectorRoot | null {
    const root = rootElementOf(this.element);
    return root ? roots.get(root)! : null;
  }

  get source(): string { return this.#root?.source ?? "script"; }
  get id(): string { return this.element.attribs.id ?? ""; }
  set id(value: string) { this.setAttribute("id", value); }
  get tagName(): string { return this.element.name; }
  get nodeName(): string { return this.element.name; }
  get isConnected(): boolean { return this.#root !== null; }

  fail(message: string): never {
    throw new SceneError(this.source, `${message} on <${this.element.name}${this.id ? ` id="${this.id}"` : ""}>`);
  }

  forget(): void {
    this.#styled = this.#variables = this.#pivot = null;
  }

  #changed(): void {
    this.#root?.changed();
  }

  #scope(): Map<string, string> {
    if (this.#variables) return this.#variables;
    this.#style();
    return this.#variables ?? this.#variablesOwn;
  }

  #style(): Map<string, string> {
    if (this.#styled) return this.#styled;
    const root = this.#root;
    const styled = new Map<string, string>();
    if (root) {
      const { parent } = this.element;
      const above = parent && !roots.has(parent as Element) ? partOf(parent as Element).#scope() : root.sheet.variables;
      const variables = new Map([...above, ...this.#variablesOwn]);
      for (const { property, value } of declarationsFor(this.element, root.sheet.rules, variables, root.source)) {
        const font = property === "font" ? parseFont(value) : null;
        if (font) for (const [name, text] of [["font-style", font.style], ["font-weight", font.weight], ["font-size", font.size], ["font-family", font.family]] as const) styled.set(name, text);
        else styled.set(property, value);
      }
      this.#variables = variables;
      this.#styled = styled;
    }
    return styled;
  }

  animationStyles(): Declaration[] {
    return [...this.#style(), ...this.#own].filter(([property]) => property.startsWith("animation")).map(([property, value]) => ({ property, value, source: this.source }));
  }

  settledText(property: string): string {
    if (property === "transform") return this.#style().get("transform") ?? "none";
    return this.#style().get(property) ?? this.element.attribs[property] ?? DEFAULTS[property] ?? (/opacity/.test(property) ? "1" : "0");
  }

  #read(property: string): string | undefined {
    return this.#own.get(property) ?? this.#style().get(property) ?? this.element.attribs[property];
  }

  #presentable(property: string, value: string): string | null {
    if (/^(calc|min|max|clamp)\(/.test(value)) return String(parseLength(value, { fontSize: 16, viewport }, () => this.fail(`unsupported value "${value}"`)).px);
    if (/^(color-mix|okl|lab|lch|hsl|color)/.test(value)) return canvasColor(value);
    if (property === "filter" && value !== "none" && !value.startsWith("url(")) return filterReference(value, this.#inherited("color") ?? "black");
    if (/^(clip-path|mask|filter)$/.test(property) && value.startsWith("url(")) return value.replace(/["']/g, "");
    return value;
  }

  effective(): Map<string, string> {
    const { attribs } = this.element;
    const result = new Map<string, string>();
    for (const [name, value] of Object.entries(attribs)) if (name !== "style" && name !== "class" && name !== "transform") result.set(name, value.includes("var(") || /^(color-mix|okl|calc)/.test(value) ? this.#resolved(name, value) : value);
    for (const [property, value] of [...this.#style(), ...this.#own]) {
      if (HANDLED.test(property)) continue;
      const shown = this.#presentable(property, value.includes("var(") ? this.#resolved(property, value) : value);
      if (shown !== null) result.set(property, shown);
    }
    const matrix = this.matrix();
    if (matrix !== IDENTITY) result.set("transform", `matrix(${matrix.map((value) => Number(value.toFixed(6))).join(" ")})`);
    return result;
  }

  #resolved(property: string, value: string): string {
    const variables = this.#scope();
    const text = value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/g, (_, name: string, fallback?: string) => variables.get(name) ?? fallback ?? "");
    return this.#presentable(property, text) ?? "";
  }

  #parse(text: string): Matrix {
    return parseTransformList(text, () => this.fail(`unsupported transform "${text}"`), () => this.getBBox());
  }

  path(): Path2D | null {
    return shapePath(this.element);
  }

  #inherited(property: string): string | undefined {
    for (let element: Element | null = this.element; element && !roots.has(element); element = element.parent as Element | null) {
      const value = partOf(element).#read(property);
      if (value !== undefined) return value;
    }
    return undefined;
  }

  relative(id: string): Element | null {
    const root = rootElementOf(this.element);
    return (root && inside(root).find(({ attribs }) => attribs.id === id)) ?? null;
  }

  inherited(property: string): string | undefined { return this.#inherited(property); }

  typeface(): { family: string; weight: string; style: string } {
    const outer = this.#root?.textStyle();
    return { family: this.#inherited("font-family") ?? outer?.family ?? "sans-serif", weight: this.#inherited("font-weight") ?? outer?.weight ?? "400", style: this.#inherited("font-style") ?? outer?.style ?? "normal" };
  }

  gapBetweenLetters(): number {
    const text = this.#inherited("letter-spacing");
    if (text === undefined) return this.#root?.textStyle().spacing ?? 0;
    const amount = parseFloat(text);
    return Number.isFinite(amount) ? amount * (/[\d.]em$/.test(text) ? (numbersIn(this.#inherited("font-size"))[0] ?? 16) : 1) : 0;
  }

  #measure(): { text: string; width: number } {
    const text = this.textContent.trim();
    const size = numbersIn(this.#inherited("font-size"))[0] ?? 16;
    const { family, weight, style } = this.typeface();
    measuring.font = `${style} ${weight} ${size}px ${faceFor(family, weight, style).family}`;
    measuring.letterSpacing = `${this.gapBetweenLetters()}px`;
    return { text, width: measuring.measureText(text).width };
  }

  #bounds(): Bounds | null {
    const path = this.path();
    if (path) {
      const [left, top, right, bottom] = path.computeTightBounds();
      return { left, top, right, bottom };
    }
    const { name, attribs } = this.element;
    if (name === "text" || name === "tspan") {
      const { width } = this.#measure();
      const size = numbersIn(this.#inherited("font-size"))[0] ?? 16;
      const anchor = this.#inherited("text-anchor");
      const x = (numbersIn(attribs.x)[0] ?? 0) - (anchor === "middle" ? width / 2 : anchor === "end" ? width : 0);
      const y = numbersIn(attribs.y)[0] ?? 0;
      return { left: x, top: y - size * 0.93, right: x + width, bottom: y + size * 0.24 };
    }
    if (name === "use") {
      const reference = (attribs.href ?? attribs["xlink:href"] ?? "").slice(1);
      const root = rootElementOf(this.element);
      const target = root && inside(root).find((element) => element.attribs.id === reference);
      return target ? partOf(target).#bounds() : null;
    }
    let all: Bounds | null = null;
    for (const child of this.element.children) {
      if (!isTag(child) || /^(defs|title|desc|clippath|mask|style|lineargradient|radialgradient|filter|symbol|marker|pattern)$/i.test(child.name)) continue;
      const part = partOf(child);
      const inner = part.#bounds();
      if (!inner) continue;
      const matrix = part.matrix();
      const placed = boundsOfPoints(cornerPoints(inner).map(([x, y]) => transformPoint(matrix, x, y)));
      all = all ? union(all, placed) : placed;
    }
    return all;
  }

  #initial(): Matrix {
    const css = this.#own.get("transform") ?? this.#style().get("transform");
    if (css === undefined) return this.#parse(this.element.attribs.transform ?? "");
    const matrix = this.#parse(css);
    if (matrix === IDENTITY) return matrix;
    const origin = this.#originText ?? this.#style().get("transform-origin");
    if (!origin) return matrix;
    return around(matrix, ...this.#point(origin));
  }

  #point(origin: string): [number, number] {
    const words = splitTop(origin, " ");
    const [first = "50%", second = "50%"] = /^(top|bottom)$/.test(words[0]!) ? [words[1] ?? "50%", words[0]!] : words;
    const box = this.#style().get("transform-box") ?? "view-box";
    const relative = this.#moved || /fill-box|content-box|stroke-box|border-box/.test(box);
    const bounds = (relative ? this.#bounds() : null) ?? { left: 0, top: 0, right: 0, bottom: 0 };
    if (!relative) {
      const [left = 0, top = 0, width = 0, height = 0] = numbersIn(rootElementOf(this.element)?.attribs.viewbox ?? rootElementOf(this.element)?.attribs.viewBox);
      Object.assign(bounds, { left, top, right: left + width, bottom: top + height });
    }
    const read = (word: string, start: number, size: number) => {
      const text = POSITION_KEYWORDS[word] ?? word;
      return start + (text.endsWith("%") ? (parseFloat(text) / 100) * size : parseFloat(text));
    };
    return [read(first, bounds.left, bounds.right - bounds.left), read(second, bounds.top, bounds.bottom - bounds.top)];
  }

  #originPoint(): [number, number] {
    if (this.#svgOrigin !== null) return numbersIn(this.#svgOrigin) as [number, number];
    const key = this.transformOrigin;
    if (this.#pivot?.key === key) return this.#pivot.point;
    const [x, y] = this.#point(key);
    const point = transformPoint(this.#initial(), x, y);
    this.#pivot = { key, point };
    return point;
  }

  matrix(): Matrix {
    const initial = this.#initial();
    if (!this.#moved) return initial;
    let matrix = IDENTITY;
    if (this.#rotation) matrix = multiply(matrix, rotation(this.#rotation));
    if (this.#skewX || this.#skewY) matrix = multiply(matrix, skew(this.#skewX, this.#skewY));
    if (this.#scaleX !== 1 || this.#scaleY !== 1) matrix = multiply(matrix, [this.#scaleX, 0, 0, this.#scaleY, 0, 0]);
    if (matrix !== IDENTITY) matrix = around(matrix, ...this.#originPoint());
    let [x, y] = [this.#x, this.#y];
    if (this.#xPercent || this.#yPercent) {
      const { width, height } = this.getBBox();
      x += (this.#xPercent / 100) * width;
      y += (this.#yPercent / 100) * height;
    }
    return multiply(multiply([1, 0, 0, 1, x, y], matrix), initial);
  }

  #number(value: unknown): number {
    const number = parseFloat(String(value));
    return Number.isFinite(number) ? number : this.fail(`unsupported value "${value}"`);
  }

  #move(): void {
    this.#moved = true;
    this.#changed();
  }

  get x(): number { return this.#x; }
  set x(value: unknown) { if (String(value).endsWith("%")) this.#xPercent = this.#number(value); else this.#x = this.#number(value); this.#move(); }
  get y(): number { return this.#y; }
  set y(value: unknown) { if (String(value).endsWith("%")) this.#yPercent = this.#number(value); else this.#y = this.#number(value); this.#move(); }
  get xPercent(): number { return this.#xPercent; }
  set xPercent(value: unknown) { this.#xPercent = this.#number(value); this.#move(); }
  get yPercent(): number { return this.#yPercent; }
  set yPercent(value: unknown) { this.#yPercent = this.#number(value); this.#move(); }
  get rotation(): number { return this.#rotation; }
  set rotation(value: unknown) { this.#rotation = this.#number(value); this.#move(); }
  get rotate(): number { return this.#rotation; }
  set rotate(value: unknown) { this.rotation = value; }
  get skewX(): number { return this.#skewX; }
  set skewX(value: unknown) { this.#skewX = this.#number(value); this.#move(); }
  get skewY(): number { return this.#skewY; }
  set skewY(value: unknown) { this.#skewY = this.#number(value); this.#move(); }
  get scaleX(): number { return this.#scaleX; }
  set scaleX(value: unknown) { this.#scaleX = this.#number(value); this.#move(); }
  get scaleY(): number { return this.#scaleY; }
  set scaleY(value: unknown) { this.#scaleY = this.#number(value); this.#move(); }
  get scale(): number { return this.#scaleX; }
  set scale(value: unknown) { this.#scaleX = this.#scaleY = this.#number(value); this.#move(); }
  get transformOrigin(): string { return this.#originText ?? this.#style().get("transform-origin") ?? "0% 0%"; }
  set transformOrigin(value: string) { this.#originText = String(value); this.#svgOrigin = this.#pivot = null; this.#move(); }
  get svgOrigin(): string { return this.#svgOrigin ?? this.#originPoint().join(" "); }
  set svgOrigin(value: string) { this.#svgOrigin = String(value); this.#move(); }
  get opacity(): number { return Number(this.#read("opacity") ?? 1); }
  set opacity(value: unknown) { this.#write("opacity", value); }
  get autoAlpha(): number { return this.opacity; }
  set autoAlpha(value: unknown) { this.opacity = value; this.#write("visibility", Number(value) ? "inherit" : "hidden"); }
  get alpha(): number { return this.opacity; }
  set alpha(value: unknown) { this.opacity = value; }

  #write(property: string, value: unknown): void {
    const text = value === null || value === undefined ? "" : String(value);
    if (property.startsWith("--")) {
      this.#variablesOwn.set(property, text);
      this.forget();
      restyleParts(this.element);
    } else if (property === "transform-origin") this.#originText = text || null;
    else {
      if (this.#own.get(property) === text) return;
      if (text) this.#own.set(property, text);
      else this.#own.delete(property);
    }
    if (/^transform/.test(property)) this.#pivot = null;
    this.#changed();
  }

  read(property: string): string | number {
    if (property.startsWith("--")) return this.#scope().get(property) ?? "";
    const text = this.#read(property) ?? DEFAULTS[property] ?? "";
    return /^-?[\d.]+(px)?$/.test(text) ? parseFloat(text) : text;
  }

  write(property: string, value: unknown): void { this.#write(property, value); }

  getAttribute(name: string): string | null { return this.element.attribs[name] ?? this.element.attribs[name.toLowerCase()] ?? null; }
  hasAttribute(name: string): boolean { return this.getAttribute(name) !== null; }

  setAttribute(name: string, value: unknown): void {
    const text = String(value);
    const key = name.toLowerCase() in this.element.attribs ? name.toLowerCase() : name;
    if (this.element.attribs[key] === text) return;
    this.element.attribs[key] = text;
    if (key === "class" || key === "id" || key.startsWith("data-")) structureChanged();
    this.#pivot = null;
    if (name === "class" || name === "id" || name === "style") {
      this.forget();
      restyleParts(this.element);
    }
    this.#changed();
  }

  removeAttribute(name: string): void {
    delete this.element.attribs[name];
    if (name === "class" || name === "id" || name.startsWith("data-")) structureChanged();
    this.#pivot = null;
    this.forget();
    restyleParts(this.element);
    this.#changed();
  }

  getAttributeNS(_: unknown, name: string): string | null { return this.getAttribute(name); }
  setAttributeNS(_: unknown, name: string, value: unknown): void { this.setAttribute(name, value); }

  get style(): Record<string, unknown> {
    return new Proxy({}, {
      get: (_, name) => {
        if (typeof name !== "string") return undefined;
        if (name === "setProperty") return (property: string, value: string) => this.#write(property, value);
        if (name === "getPropertyPriority") return () => "";
        if (name === "removeProperty") return (property: string) => this.#write(property, "");
        if (name === "getPropertyValue") return (property: string) => String(this.#own.get(property) ?? this.#variablesOwn.get(property) ?? "");
        return this.#own.get(toKebab(name)) ?? "";
      },
      set: (_, name, value) => {
        if (name === "cssText") {
          this.#own.clear();
          eachInlineDeclaration(String(value), (property, text) => this.#write(property, text));
        } else this.#write(toKebab(String(name)), value);
        return true;
      },
    });
  }

  get computedStyle(): Record<string, unknown> {
    const read = (property: string) => (property.startsWith("--") ? (this.#scope().get(property) ?? "") : (this.#read(property) ?? this.#inherited(property) ?? DEFAULTS[property] ?? ""));
    return new Proxy({}, { get: (_, name) => (name === "getPropertyValue" ? read : read(toKebab(String(name)))) });
  }

  get className(): { baseVal: string } { return { baseVal: this.element.attribs.class ?? "" }; }

  get classList() {
    return classListOf(() => this.element.attribs.class ?? "", (value) => this.setAttribute("class", value));
  }

  get dataset(): Record<string, string | undefined> {
    return datasetOf(this.element, toKebab, (name, value) => this.setAttribute(name, value));
  }

  get transform() {
    const wrap = (matrix: Matrix) => {
      const [a, b, c, d, e, f] = matrix;
      return { type: 1, matrix: { a, b, c, d, e, f }, setTranslate: () => {}, setMatrix: () => {} };
    };
    const own = () => this.#initial();
    return {
      baseVal: {
        get numberOfItems() { return own() === IDENTITY ? 0 : 1; },
        consolidate: () => (own() === IDENTITY ? null : wrap(own())),
        getItem: () => wrap(own()),
        clear: () => this.removeAttribute("transform"),
        initialize: ({ matrix: { a, b, c, d, e, f } }: { matrix: Record<"a" | "b" | "c" | "d" | "e" | "f", number> }) => this.setAttribute("transform", `matrix(${a} ${b} ${c} ${d} ${e} ${f})`),
      },
    };
  }
  set transform(value: unknown) { this.write("transform", value); }

  get ownerDocument(): unknown { return document; }
  get ownerSVGElement(): unknown { return this.#root?.facade() ?? null; }
  get viewportElement(): unknown { return this.ownerSVGElement; }

  get parentNode(): unknown {
    const { parent } = this.element;
    if (!parent || !isTag(parent as ChildNode)) return null;
    return roots.get(parent as Element)?.facade() ?? partOf(parent as Element);
  }

  get parentElement(): unknown { return this.parentNode; }
  get children(): VectorPart[] { return this.element.children.filter(isTag).map(partOf); }
  get childNodes(): unknown[] { return this.element.children.map((child) => (isTag(child) ? partOf(child) : child)); }
  get childElementCount(): number { return this.children.length; }
  get firstChild(): unknown { return this.childNodes[0] ?? null; }
  get lastChild(): unknown { return this.childNodes.at(-1) ?? null; }
  get firstElementChild(): VectorPart | null { return this.children[0] ?? null; }
  get lastElementChild(): VectorPart | null { return this.children.at(-1) ?? null; }

  #near(step: number): VectorPart | null {
    const list = (this.element.parent?.children ?? []).filter((child) => isTag(child as ChildNode)) as Element[];
    const found = list[list.indexOf(this.element) + step];
    return found ? partOf(found) : null;
  }

  get nextElementSibling(): VectorPart | null { return this.#near(1); }
  get previousElementSibling(): VectorPart | null { return this.#near(-1); }
  get nextSibling(): VectorPart | null { return this.#near(1); }

  appendChild<T>(child: T): T { insertInto(this.element, child, null); return child; }
  append(...children: unknown[]): void { for (const child of children) insertInto(this.element, child, null); }
  insertBefore<T>(child: T, before: unknown): T { insertInto(this.element, child, before); return child; }
  removeChild<T>(child: T): T { detach(elementOf(child)); return child; }
  remove(): void { detach(this.element); }

  replaceChildren(...children: unknown[]): void {
    this.element.children = [];
    this.#changed();
    this.append(...children);
  }

  cloneNode(deep = false): VectorPart {
    const copy = (element: Element, all: boolean): Element => {
      const twin = new Element(element.name, { ...element.attribs });
      const part = partOf(twin);
      for (const [property, value] of partOf(element).#own) part.#own.set(property, value);
      if (all) for (const child of element.children) {
        const next = isTag(child) ? copy(child, true) : isText(child) ? new Text(child.data) : null;
        if (!next) continue;
        next.parent = twin;
        twin.children.push(next);
      }
      return twin;
    };
    return partOf(copy(this.element, deep));
  }

  get textContent(): string {
    const read = (nodes: ChildNode[]): string => nodes.map((node) => (isText(node) ? node.data : isTag(node) ? read(node.children) : "")).join("");
    return read(this.element.children);
  }

  set textContent(value: unknown) {
    const text = String(value ?? "");
    if (this.element.children.length === 1 && this.textContent === text) return;
    this.element.children = [];
    if (text) insertInto(this.element, text, null);
    this.#changed();
  }

  get outerHTML(): string { return serialize(this.element, { xmlMode: "foreign" }); }
  get innerHTML(): string { return serialize(this.element.children, { xmlMode: "foreign" }); }
  set innerHTML(value: string) {
    this.element.children = [];
    for (const child of parseDocument(`<svg>${value}</svg>`, { recognizeSelfClosing: true }).children.flatMap((node) => (isTag(node) ? node.children : []))) insertInto(this.element, { element: child }, null);
    this.#changed();
  }

  matches(selector: string): boolean { return matches(this.element, selector); }
  closest(selector: string): unknown { return this.matches(selector) ? this : ((this.parentNode as VectorPart | null)?.closest(selector) ?? null); }
  contains(other: unknown): boolean { return other === this || partsIn(this.element).includes(other as VectorPart); }
  querySelectorAll(selector: string): VectorPart[] { return withScope(this.element, selector, (query) => partsIn(this.element).filter((part) => part.matches(query))); }
  querySelector(selector: string): VectorPart | null { return this.querySelectorAll(selector)[0] ?? null; }
  addEventListener(): void {}
  removeEventListener(): void {}

  getBBox() {
    const { left, top, right, bottom } = this.#bounds() ?? { left: 0, top: 0, right: 0, bottom: 0 };
    return { x: left, y: top, width: right - left, height: bottom - top };
  }

  getCTM(): Record<"a" | "b" | "c" | "d" | "e" | "f", number> {
    let matrix = this.matrix();
    for (let parent = this.element.parent as Element | null; parent && !roots.has(parent); parent = parent.parent as Element | null) matrix = multiply(partOf(parent).matrix(), matrix);
    const [a, b, c, d, e, f] = matrix;
    return { a, b, c, d, e, f };
  }

  getScreenCTM(): Record<"a" | "b" | "c" | "d" | "e" | "f", number> {
    const own = this.getCTM();
    const [a, b, c, d, e, f] = multiply(this.#root?.place() ?? IDENTITY, [own.a, own.b, own.c, own.d, own.e, own.f]);
    return { a, b, c, d, e, f };
  }

  getBoundingClientRect() {
    const { x, y, width, height } = this.getBBox();
    const { a, b, c, d, e, f } = this.getScreenCTM();
    return clientRect(cornerPoints({ left: x, top: y, right: x + width, bottom: y + height }).map(([px, py]) => transformPoint([a, b, c, d, e, f], px, py)));
  }

  getTotalLength(): number {
    const path = this.path();
    return path ? (linesOf(path).at(-1)?.at ?? 0) : this.fail("getTotalLength needs a shape");
  }

  getComputedTextLength(): number { return this.#measure().width; }

  getPointAtLength(distance: number) {
    const { x, y } = pointAt(linesOf(this.path() ?? this.fail("getPointAtLength needs a shape")), Number(distance));
    return { x, y, matrixTransform: ({ a, b, c, d, e, f }: Record<"a" | "b" | "c" | "d" | "e" | "f", number>) => ({ x: a * x + c * y + e, y: b * x + d * y + f }) };
  }
}

for (const name of PAINT) {
  const attribute = toKebab(name);
  Object.defineProperty(VectorPart.prototype, name, {
    get(this: VectorPart) { return this.read(attribute); },
    set(this: VectorPart, value: unknown) { this.write(attribute, value); },
  });
}
