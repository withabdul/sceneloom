import { type ChildNode, Element, isTag, Text } from "domhandler";
import { parseDocument } from "htmlparser2";
import { structureChanged } from "../css/match.ts";
import type { Rule } from "../css/types.ts";
import type { Matrix } from "../geometry/matrix.ts";
import { VectorPart } from "./part.ts";

export interface VectorRoot {
  source: string;
  sheet: { rules: Rule[]; variables: Map<string, string> };
  textStyle(): { family: string; weight: string; style: string; spacing: number };
  changed(): void;
  facade(): unknown;
  place(): Matrix;
}

export const roots = new WeakMap<Element, VectorRoot>();
const parts = new WeakMap<Element, VectorPart>();

export const rootElementOf = (element: Element): Element | null => {
  let top: Element = element;
  while (top.parent && isTag(top.parent as ChildNode) && !roots.has(top)) top = top.parent as Element;
  return roots.has(top) ? top : null;
};

export const attachRoot = (element: Element, root: VectorRoot): void => void roots.set(element, root);

export const partOf = (element: Element): VectorPart => {
  let part = parts.get(element);
  if (!part) parts.set(element, (part = new VectorPart(element)));
  return part;
};

export const parseVectors = (text: string): VectorPart | null => {
  const root = parseDocument(text, { xmlMode: true }).children.find(isTag);
  return root ? partOf(root) : null;
};

export const inside = (element: Element): Element[] => element.children.flatMap((child) => (isTag(child) ? [child, ...inside(child)] : []));
export const partsIn = (element: Element): VectorPart[] => inside(element).map(partOf);

export const restyleParts = (element: Element): void => {
  for (const child of inside(element)) parts.get(child)?.forget();
};

export const elementOf = (item: unknown): ChildNode => {
  if (item instanceof VectorPart) return item.element;
  const { element, data } = (item ?? {}) as { element?: Element; data?: string };
  return element ?? new Text(data ?? String(item));
};

export const detach = (child: ChildNode): void => {
  structureChanged();
  const { parent } = child;
  if (!parent) return;
  const root = isTag(parent as ChildNode) ? rootElementOf(parent as Element) : null;
  parent.children = parent.children.filter((item) => item !== child) as ChildNode[];
  child.parent = null;
  if (root) roots.get(root)!.changed();
};

export const insertInto = (parent: Element, item: unknown, before: unknown): void => {
  structureChanged();
  const inner = (item as { tag?: string; element?: Element } | null)?.tag === "#fragment" ? [...(item as { element: Element }).element.children] : null;
  if (inner) {
    for (const one of inner) insertInto(parent, isTag(one) ? { element: one } : one, before);
    return;
  }
  const child = elementOf(item);
  detach(child);
  const reference = before ? parent.children.indexOf(elementOf(before)) : -1;
  parent.children.splice(reference < 0 ? parent.children.length : reference, 0, child);
  child.parent = parent;
  if (isTag(child)) {
    parts.get(child)?.forget();
    restyleParts(child);
  }
  const root = rootElementOf(parent);
  if (root) roots.get(root)!.changed();
};
