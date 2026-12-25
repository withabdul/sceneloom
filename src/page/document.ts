import { matches, withScope } from "../css/match.ts";
import { nodeList } from "../dom/node-list.ts";
import { createElement, createVector, StageNode, walk } from "../dom/node.ts";
import { facadeOf } from "../dom/surface.ts";
import type { Project } from "../project.ts";
import { VectorPart } from "../vector/part.ts";
import { globals } from "./globals.ts";

type Target = StageNode | VectorPart;

export const exposed = (target: Target | undefined) => (target instanceof VectorPart ? target : facadeOf(target));

const inTemplate = (node: StageNode, root: StageNode): boolean => {
  for (let above = node.parent; above && above !== root; above = above.parent) if (above.tag === "template") return true;
  return root.tag === "template" && node !== root;
};

export const createDocument = (project: Project, { add, remove }: { add: unknown; remove: unknown }) => {
  const select = (root: StageNode, query: string): Target[] => withScope(root.element, query, (selector) => {
    const found: Target[] = [];
    walk(root, (node) => {
      if (node !== root && inTemplate(node, root)) return;
      if (!node.pseudo && (node !== root || root === project.root) && matches(node.element, selector)) found.push(node);
      if (node.vector) for (const part of node.vector.parts) if (matches(part.element, selector)) found.push(part);
    });
    return found;
  });
  const create = (tag: string) => facadeOf(createElement(tag, "script"));
  const text = (value: string) => ({ nodeType: 3, data: value, get textContent() { return this.data; }, set textContent(next: string) { this.data = next; } });
  Object.assign(globals, {
    document: {
      getElementById: (id: string) => exposed(select(project.root, "*").find((node) => node.id === id) ?? (project.body?.id === id ? project.body : project.loose.get(id))),
      importNode: (node: { nodeName?: string; cloneNode(deep: boolean): unknown }, deep = false) => (/fragment/i.test(node.nodeName ?? "") ? node : node.cloneNode(deep)),
      adoptedStyleSheets: [],
      querySelector: (selector: string) => exposed(select(project.root, selector)[0] ?? project.templates.find((node) => node.matches(selector))),
      querySelectorAll: (selector: string) => nodeList(select(project.root, selector).map(exposed)),
      getElementsByClassName: (name: string) => nodeList(select(project.root, `.${name}`).map(exposed)),
      getElementsByTagName: (name: string) => nodeList(select(project.root, name).map(exposed)),
      createElement: create,
      createElementNS: (space: string, tag: string) => (/svg/.test(space ?? "") && tag.toLowerCase() !== "svg" ? createVector(tag) : create(tag)),
      createTextNode: text,
      createDocumentFragment: () => create("#fragment"),
      createComment: () => "",
      createEvent: () => ({ initEvent() {}, initCustomEvent() {} }),
      createTreeWalker: (start: StageNode, show = 0xffffffff) => {
        const list: unknown[] = [];
        const visit = (node: { childNodes?: unknown[]; nodeType?: number }) => {
          for (const child of node.childNodes ?? []) {
            const text = (child as { nodeType?: number }).nodeType === 3;
            if (text ? show & 4 : show & 1) list.push(child);
            if (!text) visit(child as { childNodes?: unknown[] });
          }
        };
        visit(start as never);
        let at = -1;
        return { root: start, get currentNode() { return at < 0 ? start : list[at]; }, nextNode: () => (at + 1 < list.length ? list[++at] : null) };
      },
      createRange: () => ({ setStart() {}, setEnd() {}, selectNodeContents(node: StageNode) { Object.assign(this, { node }); }, selectNode(node: StageNode) { Object.assign(this, { node }); }, getBoundingClientRect() { return (this as unknown as { node: StageNode }).node.getBoundingClientRect(); }, getClientRects() { return [(this as unknown as { node: StageNode }).node.getBoundingClientRect()]; }, cloneContents: () => create("#fragment"), detach() {} }),
      dispatchEvent: (event: { type: string; detail?: unknown }) => (globals.dispatchEvent as Function)(event),
      head: create("head"),
      currentScript: null,
      title: "",
      hidden: false,
      visibilityState: "visible",
      defaultView: globalThis,
      addEventListener: add,
      removeEventListener: remove,
      readyState: "complete",
      fonts: { ready: Promise.resolve(), load: () => Promise.resolve([]), check: () => true },
      documentElement: project.body ?? project.root,
      baseURI: "http://localhost/index.html",
      body: project.root,
    },
  });
  return select;
};
