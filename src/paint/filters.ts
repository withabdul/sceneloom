import { StageNode } from "../dom/node.ts";
import { type Bounds, union } from "../geometry/bounds.ts";
import { notice } from "../notices.ts";
import { canvasColor, parseAngle, parseCalls, parseLength, parseNumber, splitTop, viewport } from "../values.ts";
import { VectorPart } from "../vector/part.ts";
import { filterReach } from "../vector/svg-filter.ts";

interface Effects {
  filter: string;
  spread: number;
  opacity: number;
  clip: string;
  blend: string;
}

const FILTERS = new Set(["blur", "brightness", "contrast", "grayscale", "saturate", "sepia", "hue-rotate", "invert", "opacity", "drop-shadow"]);
const filterCache = new Map<string, { filter: string; spread: number }>();

export const filterOf = (text: string, node: StageNode): { filter: string; spread: number } => {
  if (!text || text === "none") return { filter: "", spread: 0 };
  const key = `${node.css.fontSize}|${text}`;
  const cached = filterCache.get(key);
  if (cached) return cached;
  const fail = () => node.fail(`unsupported filter "${text}"`);
  const pixels = (word: string) => (/^-?[\d.]+(e-?\d+)?$/.test(word) ? Number(word) : parseLength(word, { fontSize: node.css.fontSize, viewport }, fail).px);
  const parts: string[] = [];
  let spread = 0;
  for (const { name, args } of parseCalls(text, fail)) {
    if (name === "url" && args.includes("#")) continue;
    if (!FILTERS.has(name)) {
      notice(`${node.source}: filter not drawn: ${name}(${args})`);
      continue;
    }
    if (name === "blur") {
      const radius = args ? pixels(args) : 0;
      if (radius <= 0) continue;
      spread += radius * 3;
      parts.push(`blur(${radius}px)`);
    } else if (name === "drop-shadow") {
      const words = splitTop(args, " ");
      const color = words.find((word) => !/^-?[\d.]/.test(word)) ?? node.css.color;
      const [x = 0, y = 0, radius = 0] = words.filter((word) => /^-?[\d.]/.test(word)).map(pixels);
      spread += Math.max(Math.abs(x), Math.abs(y)) + radius * 3;
      parts.push(`drop-shadow(${x}px ${y}px ${radius}px ${canvasColor(color)})`);
    } else if (name === "hue-rotate") {
      const angle = parseAngle(args || "0deg", fail);
      if (angle) parts.push(`hue-rotate(${angle}deg)`);
    } else {
      const amount = parseNumber(args || "1", fail);
      const neutral = /^(brightness|contrast|saturate|opacity)$/.test(name) ? 1 : 0;
      if (amount !== neutral) parts.push(`${name}(${amount})`);
    }
  }
  const result = { filter: parts.join(" "), spread };
  if (filterCache.size > 2000) filterCache.clear();
  filterCache.set(key, result);
  return result;
};

export const svgFiltersOf = (node: StageNode): VectorPart[] => {
  const text = String(node.animated.get("filter") ?? node.filter);
  return [...text.matchAll(/url\(\s*["']?#([^"')]+)["']?\s*\)/g)].flatMap(([whole, id]) => {
    const found = document.getElementById(id!) as unknown;
    if (found instanceof VectorPart) return [found];
    notice(`${node.source}: filter not found: ${whole}`);
    return [];
  });
};

export const reachOf = (node: StageNode, bounds: Bounds): Bounds => svgFiltersOf(node).reduce((all, filter) => union(all, filterReach(filter, node.box)), bounds);

export const effectsOf = (node: StageNode): Effects => ({
  ...filterOf(node.animated.get("filter") ?? node.filter, node),
  opacity: Number(node.animated.get("opacity") ?? node.opacity),
  clip: node.css.clipPath,
  blend: node.css.mixBlendMode === "normal" ? "source-over" : node.css.mixBlendMode,
});
