import serialize from "dom-serializer";
import { type ChildNode, Element, isTag, isText, Text } from "domhandler";
import { parseDocument } from "htmlparser2";
import { computeStyle } from "../css/computed.ts";
import { matches, structureChanged } from "../css/match.ts";
import { containerUse } from "../values.ts";
import { toKebab, VectorPart } from "../vector/part.ts";
import { attachRoot, insertInto, partOf, restyleParts } from "../vector/tree.ts";
import { vectorOf, viewBoxOf } from "../vector/vector.ts";
import { classListOf, datasetOf } from "./element-helpers.ts";
import { host } from "./host.ts";
import { NodeBase } from "./node-base.ts";
import { nodeList } from "./node-list.ts";
import { StyledNode } from "./node-style.ts";
import { createShadowRoot } from "./shadow-root.ts";
import { toCamel, TWEENABLE } from "./style-names.ts";
import type { Sheet, StageChild, Tweenable } from "./types.ts";

export class StageNode extends StyledNode {
  static readonly vectors = new Set<StageNode>();

  growPseudoElements(): void {
    if (this.pseudo || /^(img|svg|canvas|video|br)$/.test(this.tag)) return;
    for (const side of ["before", "after"] as const) {
      this[side] = null;
      if (!this.sheet.rules.some((rule) => rule.pseudo === side)) continue;
      const node = new StageNode(new Element("span", {}), this.source, { rules: this.sheet.rules, variables: new Map(this.sheet.variables) });
      node.pseudo = side;
      node.parent = this;
      node.compute();
      if (node.css.content === null) continue;
      if (node.css.content) node.contents = [node.css.content];
      this[side] = node;
    }
  }

  becomeVector(): void {
    const vector = vectorOf(this.element, false);
    this.vector = vector;
    const node = this;
    attachRoot(this.element, {
      source: this.source,
      get sheet() { return node.sheet; },
      textStyle: () => ({ family: this.css?.fontFamily ?? "sans-serif", weight: this.css?.fontWeight ?? "400", style: this.css?.fontStyle ?? "normal", spacing: this.css?.letterSpacing ?? 0 }),
      changed: () => void vector.revision++,
      facade: () => this,
      place: () => {
        const { left, top } = this.getBoundingClientRect();
        const [x, y, width, height] = viewBoxOf(this.element, this.box.width ? this.box : undefined);
        const scale = Math.min(this.box.width / width, this.box.height / height) || 1;
        return [scale, 0, 0, scale, left + (this.box.width - width * scale) / 2 - x * scale, top + (this.box.height - height * scale) / 2 - y * scale];
      },
    });
    StageNode.vectors.add(this);
  }

  refresh(): void {
    if (!this.attached) return;
    this.rereadStyles();
    if (this.vector) {
      restyleParts(this.element);
      this.vector.revision++;
    }
    for (const child of this.elements) child.refresh();
    host.invalidateLayout();
  }

  getAttribute(name: string): string | null {
    return this.element.attribs[name] ?? this.element.attribs[name.toLowerCase()] ?? null;
  }

  get attributes(): { name: string; value: string }[] { return Object.entries(this.element.attribs).map(([name, value]) => ({ name, value })); }

  get viewBox(): unknown {
    const [x, y, width, height] = viewBoxOf(this.element);
    return { baseVal: { x, y, width, height } };
  }

  shadowRoot: unknown = null;

  attachShadow(): unknown {
    const root = createShadowRoot(this, host.nodeOf, (tag) => createElement(tag, "script"));
    root.host = host.facadeOf(this);
    return (this.shadowRoot = root);
  }

  get content(): StageNode {
    const fragment = createElement("#fragment", this.source);
    for (const child of this.contents) fragment.insertBefore(typeof child === "string" ? child : child.cloneNode(true), null);
    return fragment;
  }

  setAttribute(name: string, value: unknown): void {
    const key = name.toLowerCase() in this.element.attribs ? name.toLowerCase() : name;
    if (this.element.attribs[key] === String(value)) return;
    this.element.attribs[key] = String(value);
    structureChanged();
    if (name === "src" && (this.tag === "img" || (this.tag === "video" && this.source === "script"))) host.load(this);
    if (this.attached) this.refresh();
  }

  hasAttribute(name: string): boolean {
    return name in this.element.attribs;
  }

  removeAttribute(name: string): void {
    delete this.element.attribs[name];
    structureChanged();
    if (this.attached) this.refresh();
  }

  get hidden(): boolean { return this.element.attribs.hidden !== undefined; }

  set hidden(value: boolean) {
    if (value) this.setAttribute("hidden", "");
    else this.removeAttribute("hidden");
  }

  getAttributeNS(_: unknown, name: string): string | null { return this.getAttribute(name); }
  setAttributeNS(_: unknown, name: string, value: unknown): void { this.setAttribute(name, value); }
  matches(selector: string): boolean { return matches(this.element, selector); }

  closest(selector: string): unknown {
    for (let node: StageNode | null = this; node; node = node.parent) if (node.matches(selector)) return host.facadeOf(node);
    return null;
  }

  contains(other: unknown): boolean {
    if (other instanceof VectorPart) return this.contains(other.ownerSVGElement);
    for (let node = host.nodeOf(other); node; node = node.parent) if (node === this) return true;
    return false;
  }

  get isConnected(): boolean {
    let top: StageNode = this;
    while (top.parent) top = top.parent;
    return [document.body, document.documentElement].some((root) => host.nodeOf(root) === top);
  }

  cloneNode(deep = false): unknown {
    const copy = new StageNode(new Element(this.tag, { ...this.element.attribs }), this.source, this.sheet);
    copy.css = computeStyle(this.tag, null, []);
    this.copyStylesTo(copy);
    copy.parts = { ...this.parts };
    if (this.tag === "svg") copy.becomeVector();
    if (deep && this.vector) for (const child of this.vector.parts.filter(({ element }) => element.parent === this.element)) insertInto(copy.element, child.cloneNode(true), null);
    else if (deep) for (const child of this.contents) copy.insertBefore(typeof child === "string" ? child : child.cloneNode(true), null);
    return host.facadeOf(copy);
  }

  get nextElementSibling(): unknown { return this.#beside(1); }
  get previousElementSibling(): unknown { return this.#beside(-1); }

  #beside(step: number): unknown {
    const list = this.parent?.elements ?? [];
    return host.facadeOf(list[list.indexOf(this) + step]);
  }

  get childElementCount(): number { return this.children.length; }

  replaceText(index: number, items: unknown[]): void {
    const rest = this.contents.splice(index);
    this.element.children = this.element.children.slice(0, index);
    for (const item of items) this.insertBefore(item, null);
    for (const item of rest.slice(1)) {
      if (item instanceof StageNode) item.parent = null;
      this.insertBefore(item, null);
    }
    host.invalidateLayout();
  }

  replaceChild<T>(next: unknown, old: T): T {
    const text = old as { nodeType?: number; index?: number };
    if (text?.nodeType === 3 && text.index !== undefined) this.replaceText(text.index, [next]);
    else {
      this.insertBefore(next, old);
      this.removeChild(old);
    }
    return old;
  }

  removeChild<T>(child: T): T {
    const text = child as { nodeType?: number; index?: number };
    if (text?.nodeType === 3 && text.index !== undefined) {
      this.replaceText(text.index, []);
      return child;
    }
    if (child instanceof VectorPart) child.remove();
    else if (typeof child === "object" && host.nodeOf(child)) host.nodeOf(child)!.remove();
    else this.textContent = "";
    return child;
  }

  replaceChildren(...children: unknown[]): void {
    this.innerHTML = "";
    this.append(...children);
  }

  prepend(...children: unknown[]): void {
    const first = this.elements[0] && !this.vector ? this.elements[0] : null;
    for (const child of children) this.insertBefore(child, first ?? (this.vector?.parts[0] ?? null));
  }

  replaceWith(...others: unknown[]): void {
    const { parent } = this;
    if (!parent) return;
    for (const other of others) parent.insertBefore(other, this);
    this.remove();
  }

  insertAdjacentElement(position: string, element: unknown): unknown {
    if (position === "beforebegin") this.parent?.insertBefore(element, this);
    else if (position === "afterbegin") this.prepend(element);
    else if (position === "beforeend") this.append(element);
    else this.parent?.insertBefore(element, this.nextElementSibling);
    return element;
  }

  insertAdjacentHTML(position: string, html: string): void {
    const holder = new StageNode(new Element("div", {}), this.source, this.sheet);
    holder.css = computeStyle("div", null, []);
    holder.innerHTML = html;
    const items = position === "afterend" || position === "afterbegin" ? [...holder.contents].reverse() : [...holder.contents];
    for (const item of items) this.insertAdjacentElement(position, item);
  }

  get layoutSubtree(): boolean { return this.hasAttribute("layoutsubtree"); }
  set layoutSubtree(value: boolean) { if (value) this.setAttribute("layoutsubtree", ""); }

  get className(): string {
    return this.element.attribs.class ?? "";
  }

  set className(value: string) {
    this.setAttribute("class", value);
  }

  get classList() {
    return classListOf(() => this.className, (value) => (this.className = value));
  }

  get dataset(): Record<string, string | undefined> {
    return datasetOf(this.element, toKebab, (name, value) => this.setAttribute(name, value));
  }

  get parentNode() { return this.parent; }
  get parentElement() { return this.parent; }
  get children(): unknown[] { return nodeList<unknown>(this.vector && this.tag === "svg" ? this.vector.parts.filter(({ element }) => element.parent === this.element) : this.elements.map((node) => host.facadeOf(node))); }
  get childNodes(): unknown[] { return nodeList(this.contents.map((_, index) => this.#sibling(index))); }
  get firstChild(): unknown { return this.#sibling(0); }
  get lastChild(): unknown { return this.#sibling(this.contents.length - 1); }
  get nextSibling(): unknown { return this.parent ? this.parent.#sibling(this.parent.contents.indexOf(this) + 1) : null; }
  get outerHTML(): string { return serialize(this.element); }

  #sibling(index: number): unknown {
    const child = this.contents[index];
    if (child === undefined) return null;
    if (child instanceof StageNode) return host.facadeOf(child);
    const next = () => this.#sibling(index + 1);
    const node = this;
    const write = (value: string) => {
      this.contents[index] = String(value);
      host.invalidateLayout();
    };
    return {
      nodeType: 3, nodeName: "#text", parentNode: this, parentElement: this, index,
      get data() { return String(node.contents[index]); }, set data(value: string) { write(value); },
      get nodeValue() { return String(node.contents[index]); }, set nodeValue(value: string) { write(value); },
      get textContent() { return String(node.contents[index]); }, set textContent(value: string) { write(value); },
      toString: () => child,
      replaceWith: (...items: unknown[]) => this.replaceText(index, items),
      remove: () => this.replaceText(index, []),
      get nextSibling() { return next(); },
    };
  }

  get firstElementChild() { return host.facadeOf(this.elements[0]); }
  get lastElementChild() { return host.facadeOf(this.elements.at(-1)); }
  getElementById(id: string): unknown { return this.querySelector(`[id="${id}"]`); }

  querySelector(selector: string) {
    return host.part(host.select(this, selector)[0]);
  }

  getElementsByTagName(name: string): unknown[] { return this.querySelectorAll(name); }
  getElementsByClassName(name: string): unknown[] { return this.querySelectorAll(name.trim().split(/\s+/).map((part) => `.${part}`).join("")); }

  querySelectorAll(selector: string) {
    return host.select(this, selector).map((target) => host.part(target));
  }

  get textContent(): string {
    return this.contents.map((child) => (typeof child === "string" ? child : child.textContent)).join("");
  }

  set textContent(value: unknown) {
    const text = String(value ?? "");
    if (this.contents.length === 1 && this.contents[0] === text) return;
    this.#clear();
    this.element.children = text ? [new Text(text)] : [];
    this.contents = text ? [text] : [];
    host.invalidateLayout();
  }

  get innerText(): string { return this.textContent; }
  set innerText(value: unknown) { this.textContent = value; }

  get innerHTML(): string {
    return serialize(this.element.children);
  }

  set innerHTML(value: string) {
    this.#clear();
    this.element.children = [];
    if (this.tag === "svg") {
      const wrapped = parseDocument(`<svg>${value}</svg>`).children.flatMap((node) => (isTag(node) ? node.children : []));
      for (const child of wrapped) insertInto(this.element, { element: child }, null);
    } else this.#adopt(parseDocument(String(value)).children);
    host.invalidateLayout();
  }

  #clear(): void {
    for (const child of this.elements) child.parent = null;
    this.contents = [];
  }

  #adopt(children: ChildNode[]): void {
    for (const child of children) {
      if (isText(child)) this.append(child.data);
      else if (isTag(child)) {
        if (child.name === "style") host.addStyles(child.children.map((item) => (isText(item) ? item.data : "")).join(""), this.sheet.rules);
        if (/^(script|style|link)$/.test(child.name)) continue;
        const inner = child.children;
        const node = new StageNode(child, this.source, this.sheet);
        if (child.name === "svg") node.becomeVector();
        else child.children = [];
        this.append(node);
        if (child.name !== "svg") node.#adopt(inner);
      }
    }
  }

  append(...children: unknown[]): void {
    for (const child of children) this.insertBefore(child, null);
  }

  appendChild<T>(child: T): T {
    this.insertBefore(child, null);
    return child;
  }

  insertBefore<T>(given: T, before: unknown): T {
    if (this.tag === "svg") {
      insertInto(this.element, given, before);
      return given;
    }
    if (given instanceof StageNode && given.tag === "#fragment") {
      for (const item of [...given.contents]) this.insertBefore(item, before);
      given.contents = [];
      return given;
    }
    if (given instanceof VectorPart) return given;
    if (given instanceof StageNode && given.tag === "style") {
      host.addStyles(given.textContent, this.sheet.rules);
      return given;
    }
    structureChanged();
    const child: StageChild = host.nodeOf(given) ?? String((given as { data?: string } | null)?.data ?? given);
    const reference = before ? host.nodeOf(before) : null;
    if (child instanceof StageNode && child.tag === "iframe") child.fail("elements created by a script cannot load files; put them in the HTML");
    if (child instanceof StageNode) child.remove();
    const index = reference ? this.contents.indexOf(reference) : this.contents.length;
    this.contents.splice(index, 0, child);
    const item = child instanceof StageNode ? child.element : new Text(child);
    this.element.children.splice(index, 0, item);
    item.parent = this.element;
    const [prev, next] = [this.element.children[index - 1] ?? null, this.element.children[index + 1] ?? null];
    Object.assign(item, { prev, next });
    if (prev) prev.next = item;
    if (next) next.prev = item;
    if (child instanceof StageNode) {
      child.parent = this;
      child.#inherit(this.sheet);
    }
    host.invalidateLayout();
    return given;
  }

  #inherit(sheet: Sheet): void {
    this.sheet = { rules: sheet.rules, variables: new Map(sheet.variables) };
    if (!this.attached) this.compute();
    else this.rereadStyles();
    for (const child of this.elements) child.#inherit(this.sheet);
  }

  remove(): void {
    if (!this.parent) return;
    const index = this.parent.contents.indexOf(this);
    if (index >= 0) this.parent.contents.splice(index, 1);
    structureChanged();
    this.parent.element.children = this.parent.element.children.filter((child) => child !== this.element);
    if (this.element.prev) this.element.prev.next = this.element.next;
    if (this.element.next) this.element.next.prev = this.element.prev;
    this.element.prev = this.element.next = null;
    this.parent = null;
    host.invalidateLayout();
  }
}

for (const property of TWEENABLE) {
  const name = toCamel(property);
  Object.defineProperty(StageNode.prototype, name, {
    get(this: StageNode) { return this.readStyle(property); },
    set(this: StageNode, value: Tweenable) { this.writeStyle(property, value); },
  });
}

export const fitContainers = (root: StageNode): boolean => {
  if (!containerUse.seen) return false;
  let changed = false;
  const visit = (node: StageNode): void => {
    if (node.css.containerType !== "normal" && node.room && (Math.abs(node.room.width - node.box.width) > 0.5 || Math.abs(node.room.height - node.box.height) > 0.5)) {
      node.room = { width: node.box.width, height: node.box.height };
      for (const child of node.nodes) child.restyle(true);
      changed = true;
    }
    for (const child of node.elements) visit(child);
  };
  visit(root);
  return changed;
};

export const walk = (node: StageNode, visit: (node: StageNode) => void): void => {
  visit(node);
  for (const child of node.nodes) walk(child, visit);
};

const customProperties = new Proxy({}, {
  has: (target, name) => (typeof name === "string" && name.startsWith("--")) || name in target,
  get: (target, name, node: StageNode) => {
    if (typeof name !== "string" || !name.startsWith("--")) return Reflect.get(target, name);
    const text = node.sheet?.variables.get(name) ?? "0";
    return /^-?[\d.]+$/.test(text) ? Number(text) : text;
  },
  set: (_, name, value, node: StageNode) => {
    if (typeof name === "string" && name.startsWith("--")) (node.style.setProperty as (property: string, value: unknown) => void)(name, value);
    else Object.defineProperty(node, name, { value, writable: true, configurable: true, enumerable: true });
    return true;
  },
});
Object.setPrototypeOf(NodeBase.prototype, customProperties);
Object.setPrototypeOf(VectorPart.prototype, new Proxy({}, {
  has: (target, name) => (typeof name === "string" && name.startsWith("--")) || name in target,
  get: (target, name, part: VectorPart) => (typeof name === "string" && name.startsWith("--") ? part.read(name) || 0 : Reflect.get(target, name)),
  set: (_, name, value, part: VectorPart) => {
    if (typeof name === "string" && name.startsWith("--")) part.write(name, value);
    else Object.defineProperty(part, name, { value, writable: true, configurable: true, enumerable: true });
    return true;
  },
}));

export const createVector = (tag: string): VectorPart => partOf(new Element(tag, {}));

export const createElement = (tag: string, source: string): StageNode => {
  const node = new StageNode(new Element(tag.toLowerCase(), {}), source, { rules: [], variables: new Map() });
  node.css = computeStyle(node.tag, null, []);
  if (node.tag === "svg") node.becomeVector();
  return node;
};
