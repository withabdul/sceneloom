import type { Element } from "domhandler";
import type { Declaration } from "../css/types.ts";
import type { StageNode } from "../dom/node.ts";
import { numberOf } from "./elements.ts";

export const pinsOf = (element: Element, source: string, width: number, height: number): StageNode["pinned"] => {
  const { attribs, name } = element;
  const pin = (property: string, value: string): Declaration => ({ property, value, source });
  const pixels = (attribute: string, usual?: number) => `${numberOf(element, attribute, source, usual)}px`;
  if (attribs["data-mounted-root"] !== undefined) {
    const side = (property: "width" | "height") => pin(property, attribs[`data-${property}`] ? pixels(`data-${property}`) : "100%");
    return { before: [], after: [side("width"), side("height")] };
  }
  if (name === "iframe") {
    const sized = (side: "width" | "height", usual: number) => pin(side, /%$/.test(attribs[side] ?? "") ? attribs[side]! : pixels(side, usual));
    const frame = attribs.frameborder === "0" ? [] : [pin("border", "2px solid #767676")];
    return { before: [sized("width", 300), sized("height", 150), ...frame], after: [pin("overflow", "hidden")] };
  }
  if (attribs["data-composition-src"]) {
    return { before: [pin("top", "0px"), pin("left", "0px"), pin("width", pixels("data-width", width)), pin("height", pixels("data-height", height))], after: [pin("position", "absolute")] };
  }
  return name === "template" ? { before: [], after: [pin("display", "none")] } : null;
};
