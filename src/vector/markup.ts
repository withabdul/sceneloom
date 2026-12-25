import { createCanvas } from "@napi-rs/canvas";
import { type ChildNode, type Element, isTag, isText } from "domhandler";
import { faceFor } from "../fonts/faces.ts";
import { type Corner, cornersOf, linesOf, numbersIn } from "../geometry/path.ts";
import { notice } from "../notices.ts";
import type { VectorPart } from "./part.ts";
import { partOf } from "./tree.ts";

type Shown = Map<string, string>;

const TEXT = /^(text|tspan|textpath)$/i;
const SHAPE = /^(path|line|polyline|polygon|rect|circle|ellipse)$/;
const MARKED = /^(path|line|polyline|polygon)$/;
const MARKER_SIDES = ["marker-start", "marker-mid", "marker-end"] as const;
const DECORATIONS = [["underline", 0.12], ["line-through", -0.28], ["overline", -0.88]] as const;
const measuring = createCanvas(1, 1).getContext("2d");

const escaped = (value: string): string => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
const written = (shown: Shown): string => [...shown].map(([name, value]) => ` ${name}="${escaped(value)}"`).join("");
const attribute = ({ attribs }: Element, name: string): string | undefined => attribs[name] ?? attribs[name.toLowerCase()];
const rounded = (value: number): number => Number(value.toFixed(4));
const turnedBy = (shown: Shown, change: string): void => void shown.set("transform", `${shown.get("transform") ?? ""} ${change}`.trim());

const sizeOf = (part: VectorPart): number => numbersIn(part.inherited("font-size"))[0] ?? 16;

const cased = (text: string, node: Element): string => {
  const kind = partOf(node).inherited("text-transform");
  if (kind === "uppercase") return text.toUpperCase();
  if (kind === "lowercase") return text.toLowerCase();
  return kind === "capitalize" ? text.replace(/(^|\s)\p{L}/gu, (letter) => letter.toUpperCase()) : text;
};

const gapsIn = (node: Element): number[] => {
  const part = partOf(node);
  const [letter, word] = [part.gapBetweenLetters(), numbersIn(part.inherited("word-spacing"))[0] ?? 0];
  return node.children.flatMap((child) => (isText(child) ? [...child.data.replace(/\s+/g, " ")].map((sign) => letter + (sign === " " ? word : 0)) : isTag(child) ? gapsIn(child) : []));
};

const spaceOut = (shown: Shown, node: Element): void => {
  const gaps = gapsIn(node);
  if (gaps.length < 2) return;
  const length = numbersIn(attribute(node, "textLength"))[0];
  if (length) {
    const missing = (length - partOf(node).getBBox().width) / (gaps.length - 1);
    gaps.forEach((gap, index) => (gaps[index] = gap + missing));
  }
  if (gaps.every((gap) => !gap)) return;
  const own = numbersIn(shown.get("dx"));
  shown.set("dx", gaps.map((_, index) => rounded((own[index] ?? 0) + (gaps[index - 1] ?? 0))).join(" "));
};

const riseOf = (part: VectorPart): number => {
  const kind = part.inherited("dominant-baseline") ?? part.inherited("alignment-baseline");
  if (!kind || /^(auto|alphabetic|baseline)$/.test(kind)) return 0;
  const { family, weight, style } = part.typeface();
  measuring.font = `${style} ${weight} ${sizeOf(part)}px ${faceFor(family, weight, style).family}`;
  const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent, actualBoundingBoxAscent: height } = measuring.measureText("x");
  switch (kind) {
    case "middle": return height / 2;
    case "central": return (ascent - descent) / 2;
    case "mathematical": return ascent / 2;
    case "hanging": return ascent * 0.8;
    case "text-before-edge":
    case "text-top":
    case "before-edge": return ascent;
    case "text-after-edge":
    case "text-bottom":
    case "after-edge":
    case "ideographic": return -descent;
    default: return 0;
  }
};

const decorationOf = (shown: Shown, node: Element): string => {
  const part = partOf(node);
  const kind = part.inherited("text-decoration") ?? part.inherited("text-decoration-line") ?? "none";
  if (kind === "none") return "";
  const { x, width } = part.getBBox();
  const [size, y] = [sizeOf(part), numbersIn(shown.get("y"))[0] ?? 0];
  const paint = new Map([...shown].filter(([name]) => /^(fill|transform|fill-opacity)$/.test(name)));
  return DECORATIONS.filter(([word]) => kind.includes(word))
    .map(([, place]) => `<rect x="${x}" y="${rounded(y + size * place)}" width="${width}" height="${Math.max(1, size / 14)}"${written(paint)}/>`)
    .join("");
};

const textMarkup = (shown: Shown, node: Element): string => {
  const part = partOf(node);
  const { family, weight, style } = part.typeface();
  shown.set("font-family", faceFor(family, weight, style).family);
  const faded = Number(shown.get("opacity") ?? 1);
  if (node.name !== "text") {
    if (faded < 1) for (const paint of ["fill-opacity", "stroke-opacity"]) shown.set(paint, String(Number(shown.get(paint) ?? 1) * faded));
    return painted(shown, node);
  }
  spaceOut(shown, node);
  const rise = riseOf(part);
  if (rise) turnedBy(shown, `translate(0 ${rounded(rise)})`);
  if (/^(tb|vertical|sideways-rl)/.test(part.inherited("writing-mode") ?? "")) turnedBy(shown, `rotate(90 ${numbersIn(shown.get("x"))[0] ?? 0} ${numbersIn(shown.get("y"))[0] ?? 0})`);
  const markup = painted(shown, node) + decorationOf(shown, node);
  return faded < 1 ? `<g opacity="${faded}">${markup}</g>` : markup;
};

const scaleDashes = (shown: Shown, node: Element): void => {
  const named = numbersIn(attribute(node, "pathLength"))[0];
  const dashes = shown.get("stroke-dasharray");
  const path = named && dashes && dashes !== "none" ? partOf(node).path() : null;
  if (!path) return;
  const factor = (linesOf(path).at(-1)?.at ?? 0) / named!;
  shown.set("stroke-dasharray", numbersIn(dashes).map((dash) => rounded(dash * factor)).join(" "));
  shown.set("stroke-dashoffset", String(rounded((numbersIn(shown.get("stroke-dashoffset"))[0] ?? 0) * factor)));
};

const keepStroke = (shown: Shown, node: Element): void => {
  if (shown.get("vector-effect") !== "non-scaling-stroke") return;
  const { a, b, c, d } = partOf(node).getScreenCTM();
  const scale = Math.sqrt(Math.abs(a * d - b * c));
  if (scale) shown.set("stroke-width", String(rounded((numbersIn(partOf(node).inherited("stroke-width"))[0] ?? 1) / scale)));
};

const directionOf = ({ before, after }: Corner, side: string): number => {
  if (side === "marker-start" || before === null) return after ?? before ?? 0;
  if (side === "marker-end" || after === null) return before;
  return Math.atan2(Math.sin(before) + Math.sin(after), Math.cos(before) + Math.cos(after));
};

const markersOf = (shown: Shown, node: Element): string => {
  const part = partOf(node);
  const references = MARKER_SIDES.map((side) => [side, (part.inherited(side) ?? part.inherited("marker"))?.match(/url\(["']?#([^"')]+)/)?.[1]] as const);
  if (references.every(([, name]) => !name)) return "";
  const path = part.path();
  const corners = path ? cornersOf(path) : [];
  if (!corners.length) return "";
  const thick = numbersIn(part.inherited("stroke-width"))[0] ?? 1;
  const drawn = references.map(([side, name]) => {
    const marker = name ? part.relative(name) : null;
    if (!marker) return "";
    const number = (key: string, usual: number) => numbersIn(attribute(marker, key))[0] ?? usual;
    const [width, height] = [number("markerWidth", 3), number("markerHeight", 3)];
    const [left = 0, top = 0, wide = width, tall = height] = numbersIn(attribute(marker, "viewBox"));
    const fit = Math.min(width / wide, height / tall);
    const orient = attribute(marker, "orient") ?? "0";
    const size = attribute(marker, "markerUnits") === "userSpaceOnUse" ? 1 : thick;
    const inner = markupOf(marker.children).replaceAll("context-stroke", part.inherited("stroke") ?? "none").replaceAll("context-fill", part.inherited("fill") ?? "black");
    const paint = written(new Map([...partOf(marker).effective()].filter(([key]) => /^(fill|stroke)/.test(key))));
    const chosen = side === "marker-start" ? corners.slice(0, 1) : side === "marker-end" ? corners.slice(-1) : corners.slice(1, -1);
    return chosen.map((corner) => {
      const angle = orient.startsWith("auto") ? (directionOf(corner, side) * 180) / Math.PI + (orient === "auto-start-reverse" && side === "marker-start" ? 180 : 0) : parseFloat(orient) || 0;
      return `<g fill="black" stroke="none" stroke-width="1" stroke-dasharray="none" transform="translate(${rounded(corner.x)} ${rounded(corner.y)}) rotate(${rounded(angle)}) scale(${size * fit}) translate(${-number("refX", 0)} ${-number("refY", 0)})"><svg x="${left}" y="${top}" width="${wide}" height="${tall}" viewBox="${left} ${top} ${wide} ${tall}"${paint}>${inner}</svg></g>`;
    }).join("");
  }).join("");
  const change = shown.get("transform");
  return change ? `<g transform="${change}">${drawn}</g>` : drawn;
};

const strokeFirst = (shown: Shown, node: Element): boolean => {
  const order = shown.get("paint-order") ?? partOf(node).inherited("paint-order");
  return Boolean(order?.startsWith("stroke")) && (partOf(node).inherited("stroke") ?? "none") !== "none";
};

const elementMarkup = (shown: Shown, node: Element): string => `<${node.name}${written(shown)}>${markupOf(node.children)}</${node.name}>`;

const painted = (shown: Shown, node: Element): string =>
  strokeFirst(shown, node) ? elementMarkup(new Map([...shown, ["fill", "none"]]), node) + elementMarkup(new Map([...shown, ["stroke", "none"]]), node) : elementMarkup(shown, node);

const chosenIn = (node: Element): ChildNode[] => {
  const fits = (child: ChildNode) => isTag(child) && !attribute(child, "requiredExtensions") && /^(en\b|$)/i.test(attribute(child, "systemLanguage") ?? "");
  return node.children.filter(fits).slice(0, 1);
};

export const markupOf = (nodes: ChildNode[]): string =>
  nodes.map((node) => {
    if (isText(node)) return escaped(node.parent && isTag(node.parent as ChildNode) ? cased(node.data, node.parent as Element) : node.data);
    if (!isTag(node) || /^(style|script|marker|animate\w*|set)$/i.test(node.name)) return "";
    if (node.name === "switch") return markupOf(chosenIn(node));
    const shown = partOf(node).effective();
    const blend = shown.get("mix-blend-mode");
    if (blend && blend !== "normal") notice(`${partOf(node).source}: mix-blend-mode inside <svg> is not drawn: ${blend}`);
    if (TEXT.test(node.name)) return textMarkup(shown, node);
    if (!SHAPE.test(node.name)) return elementMarkup(shown, node);
    scaleDashes(shown, node);
    keepStroke(shown, node);
    return painted(shown, node) + (MARKED.test(node.name) ? markersOf(shown, node) : "");
  }).join("");
