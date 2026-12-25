import { createCanvas, ImageData, Path2D, type SKRSContext2D } from "@napi-rs/canvas";
import { createElement } from "../dom/node.ts";
import { facadeOf, nodeOf } from "../dom/surface.ts";
import { PageWorker } from "../page-worker.ts";
import type { Project } from "../project.ts";
import { parseColor } from "../values.ts";
import { VectorPart } from "../vector/part.ts";
import { parseVectors } from "../vector/tree.ts";
import { globals, type Listener } from "./globals.ts";
import { PageRequest } from "./request.ts";

const TAGGED_ELEMENTS: Record<string, string[]> = {
  Canvas: ["canvas"], Image: ["img"], Video: ["video"], Audio: ["audio"], Media: ["video", "audio"], Source: ["source"], Div: ["div"], Span: ["span"], Style: ["style"], Script: ["script"], Input: ["input"], Template: ["template"], IFrame: ["iframe"], Anchor: ["a"], Paragraph: ["p"],
};

export const createWindow = (project: Project) => {
  const listeners = new Map<string, Set<Listener>>();
  const emit = (type: string, detail?: unknown) => {
    for (const listener of listeners.get(type) ?? []) listener({ type, detail });
  };
  const add = (type: string, listener: Listener) => {
    if (type === "DOMContentLoaded" || type === "load") return void queueMicrotask(() => listener({ type }));
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type)!.add(listener);
  };
  const remove = (type: string, listener: Listener) => void listeners.get(type)?.delete(listener);
  class Quiet {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): unknown[] { return []; }
  }
  class SceneEvent {
    type: string;
    detail: unknown;
    constructor(type: string, options: { detail?: unknown } = {}) {
      this.type = type;
      this.detail = options.detail;
    }
    preventDefault(): void {}
    stopPropagation(): void {}
  }
  class SceneElement {
    static [Symbol.hasInstance](value: unknown): boolean { return nodeOf(value) !== null || value instanceof VectorPart; }
  }
  const tagged = Object.entries(TAGGED_ELEMENTS).map(([name, tags]) => [`HTML${name}Element`, class {
    static [Symbol.hasInstance](value: unknown): boolean { return tags.includes(nodeOf(value)?.tag ?? ""); }
  }]);
  class SceneVector {
    static [Symbol.hasInstance](value: unknown): boolean { return value instanceof VectorPart || nodeOf(value)?.tag === "svg"; }
  }
  class SceneContext2D {
    drawElementImage(): void {}
    static [Symbol.hasInstance](value: unknown): boolean { return typeof (value as SKRSContext2D | null)?.fillRect === "function"; }
  }
  class SceneList {
    static [Symbol.hasInstance](value: unknown): boolean { return Array.isArray(value) && value.length > 0 && value[0] instanceof SceneElement; }
  }
  for (const [name, value] of Object.entries({
    ...Object.fromEntries(tagged),
    Element: SceneElement, HTMLElement: SceneElement, Node: SceneElement, SVGElement: SceneVector, SVGGraphicsElement: SceneVector, SVGPathElement: SceneVector,
    NodeFilter: { SHOW_TEXT: 4, SHOW_ELEMENT: 1, SHOW_ALL: 0xffffffff, FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3 },
    CSS: { supports: (property: string, value?: string) => (property === "color" && value ? parseColor(value) !== null : true), escape: (text: string) => text.replace(/[^\w-]/g, (char) => `\\${char}`) },
    ProgressEvent: SceneEvent, PointerEvent: SceneEvent, MouseEvent: SceneEvent, KeyboardEvent: SceneEvent, Text: class {},
    DOMParser: class {
      parseFromString(text: string, type: string) {
        if (type === "text/html") {
          const body = createElement("body", "script");
          body.innerHTML = text;
          const page = facadeOf(body) as Record<string, any>;
          return { body: page, documentElement: page, querySelector: (selector: string) => page.querySelector(selector), querySelectorAll: (selector: string) => page.querySelectorAll(selector), getElementById: (id: string) => page.querySelector(`[id="${id}"]`) };
        }
        const root = parseVectors(text);
        const all = (selector: string) => (root ? [...(root.matches(selector) ? [root] : []), ...root.querySelectorAll(selector)] : []);
        return { documentElement: root, firstChild: root, childNodes: [root], querySelector: (selector: string) => all(selector)[0] ?? null, querySelectorAll: all, getElementsByTagName: all, getElementById: (id: string) => all(`[id="${id}"]`)[0] ?? null };
      }
    },
    Worker: PageWorker, XMLHttpRequest: PageRequest, ImageData, CanvasRenderingContext2D: SceneContext2D, NodeList: SceneList, HTMLCollection: SceneList, DocumentFragment: class {}, ShadowRoot: class {},
    XMLSerializer: class { serializeToString(node: { outerHTML?: string }): string { return node.outerHTML ?? ""; } },
    ResizeObserver: Quiet, MutationObserver: Quiet, IntersectionObserver: Quiet, Event: SceneEvent, CustomEvent: SceneEvent, Path2D, OffscreenCanvas: function (width: number, height: number) { return createCanvas(width, height); },
    location: { href: "http://localhost/index.html", search: "", hash: "", pathname: "/index.html", origin: "http://localhost", protocol: "http:", host: "localhost" },
    matchMedia: (query: string) => ({ matches: /no-preference|min-width/.test(query), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    scrollX: 0, scrollY: 0, scrollTo() {},
  })) Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
  Object.assign(globals, {
    window: globalThis,
    self: globalThis,
    innerWidth: project.width,
    innerHeight: project.height,
    devicePixelRatio: 1,
    addEventListener: add,
    removeEventListener: remove,
    dispatchEvent: (event: { type: string; detail?: unknown }) => emit(event.type, event.detail),
    getComputedStyle: (target: unknown) => (target instanceof VectorPart ? target : nodeOf(target))?.computedStyle,
    __timelines: {},
    __hf: { buildReady: {}, seek() {} },
    __player: { seek() {}, renderSeek() {} },
  });
  return {
    emit,
    add,
    remove,
  };
};
