import { type ChildNode, type Element, isTag } from "domhandler";
import { SceneError } from "../errors.ts";

export const elementsOf = (nodes: ChildNode[]): Element[] => nodes.flatMap((node) => (isTag(node) ? [node, ...elementsOf(node.children)] : []));
export const textOf = (element: Element): string => element.children.map((child) => ("data" in child ? child.data : "")).join("");
export const urlsIn = (css: string): string[] => [...css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]+))\s*\)/g)].map((match) => match[1] ?? match[2] ?? match[3]!);

export const numberOf = (element: Element, name: string, source: string, fallback?: number): number => {
  const text = element.attribs[name];
  if (text === undefined && fallback !== undefined) return fallback;
  const value = Number(text);
  if (fallback !== undefined && !Number.isFinite(value)) return fallback;
  if (text === undefined || !Number.isFinite(value)) throw new SceneError(source, `<${element.name} id="${element.attribs.id ?? ""}"> needs a numeric ${name}`);
  return value;
};

export const lengthOf = (element: Element, source: string, usual: number): number =>
  numberOf(element, "data-duration", source, element.attribs["data-end"] === undefined ? usual : numberOf(element, "data-end", source) - numberOf(element, "data-start", source, 0));
