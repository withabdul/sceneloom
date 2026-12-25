import render from "dom-serializer";
import type { Element } from "domhandler";
import { parseDocument } from "htmlparser2";
import type { Vector } from "../dom/types.ts";
import { filterDefinitions } from "./filters.ts";
import { markupOf } from "./markup.ts";
import { partsIn } from "./tree.ts";

const CASED = ["linearGradient", "radialGradient", "clipPath", "textPath", "foreignObject", "feGaussianBlur", "feColorMatrix", "feTurbulence", "feDisplacementMap", "feComposite", "feMerge", "feMergeNode", "feOffset", "feFlood", "feBlend", "feMorphology", "feComponentTransfer", "feFuncR", "feFuncG", "feFuncB", "feFuncA", "feDropShadow", "feImage", "feTile", "feDiffuseLighting", "feSpecularLighting", "fePointLight", "feDistantLight", "feSpotLight", "feConvolveMatrix", "animateTransform", "animateMotion"];
const CASED_ATTRIBUTES = ["viewBox", "preserveAspectRatio", "gradientUnits", "gradientTransform", "patternUnits", "patternContentUnits", "patternTransform", "clipPathUnits", "maskUnits", "maskContentUnits", "filterUnits", "primitiveUnits", "stdDeviation", "baseFrequency", "numOctaves", "stitchTiles", "xChannelSelector", "yChannelSelector", "tableValues", "kernelMatrix", "spreadMethod", "markerWidth", "markerHeight", "markerUnits", "refX", "refY", "pathLength", "textLength", "lengthAdjust", "startOffset", "surfaceScale", "specularConstant", "specularExponent", "diffuseConstant", "edgeMode", "pointsAtX", "pointsAtY", "pointsAtZ"];
const casedNames = new Map([...CASED, ...CASED_ATTRIBUTES].map((name) => [name.toLowerCase(), name]));

const restoreCase = (text: string): string =>
  text.replace(/<\/?([a-z][\w]*)|\s([a-z][\w]*)(?==")/g, (whole, tag?: string, attribute?: string) => {
    const name = tag ?? attribute!;
    const proper = casedNames.get(name);
    return proper ? whole.slice(0, whole.length - name.length) + proper : whole;
  });

const pixels = (text: string | undefined): number | null => {
  const match = text?.match(/^\s*([\d.]+)(px)?\s*$/);
  return match ? Number(match[1]) : null;
};

const declaredBox = ({ attribs }: Element): number[] => (attribs.viewBox ?? attribs.viewbox ?? "").split(/[\s,]+/).filter(Boolean).map(Number);

const naturalOf = (svg: Element): { width: number; height: number } => {
  const declared = declaredBox(svg);
  const ratio = declared[2] && declared[3] ? declared[2] / declared[3] : null;
  let width = pixels(svg.attribs.width);
  let height = pixels(svg.attribs.height);
  width ??= height !== null && ratio ? height * ratio : (declared[2] ?? 300);
  height ??= ratio ? width / ratio : 150;
  return { width, height };
};

export const viewBoxOf = (svg: Element, size = naturalOf(svg)): [number, number, number, number] => {
  const declared = declaredBox(svg);
  return declared.length === 4 ? (declared as [number, number, number, number]) : [0, 0, size.width, size.height];
};

export const vectorOf = (svg: Element, stretch: boolean): Vector => ({
  get width() { return naturalOf(svg).width; },
  get height() { return naturalOf(svg).height; },
  get parts() { return stretch ? [] : partsIn(svg); },
  revision: 0,
  markup: ({ wide, tall, color, detail, spill, attributes: extra = {} }) => {
    const { class: _, style: __, viewbox: ___, viewBox: ____, preserveaspectratio, preserveAspectRatio = preserveaspectratio, ...rest } = svg.attribs;
    const [boxX, boxY, boxWidth, boxHeight] = declaredBox(svg).length === 4 ? viewBoxOf(svg) : stretch ? viewBoxOf(svg) : [0, 0, wide, tall];
    const attributes: Record<string, unknown> = { xmlns: "http://www.w3.org/2000/svg", "xmlns:xlink": "http://www.w3.org/1999/xlink", ...rest, ...extra, color };
    if (spill) {
      const scale = Math.min(wide / boxWidth, tall / boxHeight);
      const left = boxX - ((wide - boxWidth * scale) / 2 + wide * spill) / scale;
      const top = boxY - ((tall - boxHeight * scale) / 2 + tall * spill) / scale;
      const factor = 1 + spill * 2;
      Object.assign(attributes, { viewBox: `${left} ${top} ${(wide * factor) / scale} ${(tall * factor) / scale}`, width: wide * factor * detail, height: tall * factor * detail });
    } else {
      Object.assign(attributes, { viewBox: `${boxX} ${boxY} ${boxWidth} ${boxHeight}`, width: wide * detail, height: tall * detail });
      if (stretch) attributes.preserveAspectRatio = "none";
      else if (preserveAspectRatio) attributes.preserveAspectRatio = preserveAspectRatio;
    }
    const opening = Object.entries(attributes).map(([name, value]) => `${name}="${String(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;")}"`);
    const content = stretch ? render(svg.children, { xmlMode: "foreign" }) : markupOf(svg.children);
    return restoreCase(`<svg ${opening.join(" ")}>${stretch ? "" : filterDefinitions(content)}${content}</svg>`).replace(/currentcolor/gi, color);
  },
});

export const parseVector = (text: string): Vector | null => {
  const svg = parseDocument(text, { xmlMode: true }).children.find((node): node is Element => node.type === "tag" && node.name === "svg");
  return svg ? vectorOf(svg, true) : null;
};
