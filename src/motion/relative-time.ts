import type { Element } from "domhandler";
import { SceneError } from "../errors.ts";

const REFERENCE = /^\s*([^\s+][^+]*?)\s*(?:([+-])\s*([\d.]+))?\s*$/;

export const resolveRelativeStarts = (elements: Element[], source: string, lengthOf: (element: Element) => number): void => {
  const resolving = new Set<Element>();
  const startOf = (element: Element): number => {
    const text = element.attribs["data-start"] ?? "0";
    if (text.trim() === "" || Number.isFinite(Number(text))) return Number(text);
    const byId = (id: string) => elements.find(({ attribs }) => attribs.id === id);
    const [, name = "", sign, amount = "0"] = text.match(REFERENCE) ?? [];
    const target = byId(text.trim()) ?? byId(name);
    if (!target) throw new SceneError(source, `data-start="${text}" refers to a clip that does not exist`);
    if (resolving.has(element)) throw new SceneError(source, `data-start="${text}" refers back to itself`);
    resolving.add(element);
    const end = startOf(target) + lengthOf(target);
    resolving.delete(element);
    if (!Number.isFinite(end)) throw new SceneError(source, `data-start="${text}" refers to a clip without a known length`);
    const start = Math.max(0, end + (sign === "-" ? -1 : 1) * (byId(text.trim()) ? 0 : Number(amount)));
    element.attribs["data-start"] = String(start);
    return start;
  };
  for (const element of elements) if (element.attribs["data-start"] !== undefined) startOf(element);
};
