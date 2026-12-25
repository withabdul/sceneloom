import * as csstree from "css-tree";
import { notice } from "../notices.ts";
import { ROOT_FONT_SIZE, viewport } from "../values.ts";
import { unquote } from "./syntax.ts";
import type { Declaration, Keyframe, Pseudo, StyleSheet } from "./types.ts";

const specificityOf = (selector: csstree.CssNode): number => {
  let score = 0;
  csstree.walk(selector, (node) => {
    if (node.type === "IdSelector") score += 10_000;
    else if (node.type === "ClassSelector" || node.type === "AttributeSelector" || node.type === "PseudoClassSelector") score += 100;
    else if (node.type === "TypeSelector" && node.name !== "*") score += 1;
  });
  return score;
};

const tidy = (value: string): string => {
  const text = value.trim();
  if (/["']/.test(text)) return text;
  return text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\s+/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")");
};

const declarationsOf = (block: csstree.CssNode, source: string): Declaration[] => {
  const declarations: Declaration[] = [];
  csstree.walk(block, (node) => {
    if (node.type === "Declaration") declarations.push({ property: node.property, value: tidy(csstree.generate(node.value)), source, important: Boolean(node.important) });
  });
  return declarations;
};

const keyframesOf = (block: csstree.Block, source: string): Keyframe[] => {
  const frames: Keyframe[] = [];
  block.children.forEach((node) => {
    if (node.type !== "Rule") return;
    const values = new Map(declarationsOf(node.block, source).map(({ property, value }) => [property, value]));
    for (const stop of csstree.generate(node.prelude).split(",")) {
      const offset = stop === "from" ? 0 : stop === "to" ? 1 : parseFloat(stop) / 100;
      const existing = frames.find((frame) => frame.offset === offset);
      if (existing) for (const [property, value] of values) existing.values.set(property, value);
      else frames.push({ offset, values: new Map(values) });
    }
  });
  return frames.sort((a, b) => a.offset - b.offset);
};

const splitPseudo = (selector: csstree.CssNode): { selector: string; pseudo: Pseudo | null } | null => {
  const found: { pseudo: Pseudo | null; ignored: boolean } = { pseudo: null, ignored: false };
  const base = csstree.clone(selector);
  csstree.walk(base, {
    enter(node: csstree.CssNode, item: csstree.ListItem<csstree.CssNode>, list: csstree.List<csstree.CssNode>) {
      const legacy = node.type === "PseudoClassSelector" && /^(before|after)$/.test(node.name);
      if (node.type !== "PseudoElementSelector" && !legacy) return;
      const { name } = node as csstree.PseudoElementSelector;
      if (/^(before|after)$/.test(name)) found.pseudo = name as Pseudo;
      else found.ignored = true;
      list?.remove(item);
    },
  });
  const text = csstree.generate(base);
  return found.ignored ? null : { selector: !text || /[\s>+~]$/.test(text) ? `${text}*` : text, pseudo: found.pseudo };
};

const mediaMatches = (query: string): boolean =>
  query.split(",").some((part) => {
    const text = part.trim().toLowerCase();
    const negated = /^not\s/.test(text);
    if (/\bprint\b/.test(text)) return negated;
    const features = [...text.matchAll(/\(([^()]*)\)/g)].every(([, feature = ""]) => {
      const [name = "", value = ""] = feature.split(":").map((piece) => piece.trim());
      const size = parseFloat(value) * (/r?em$/.test(value) ? ROOT_FONT_SIZE : 1);
      switch (name) {
        case "min-width": return viewport.width >= size;
        case "max-width": return viewport.width <= size;
        case "min-height": return viewport.height >= size;
        case "max-height": return viewport.height <= size;
        case "orientation": return value === (viewport.width >= viewport.height ? "landscape" : "portrait");
        case "prefers-reduced-motion": return value === "no-preference";
        case "prefers-color-scheme": return value === "light";
        case "hover":
        case "any-hover": return value === "hover";
        case "pointer":
        case "any-pointer": return value === "fine";
        default: return false;
      }
    });
    return negated ? !features : features;
  });

export const parseStyleSheet = (text: string, source: string, firstOrder = 0): StyleSheet => {
  const sheet: StyleSheet = { imports: [], initial: new Map(), rules: [], fonts: [], keyframes: new Map() };
  const root = csstree.parse(text, {
    parseValue: false,
    onParseError: (error) => notice(`${source}: invalid CSS ignored: ${error.message}`),
  });
  if (root.type !== "StyleSheet") return sheet;
  const visit = (node: csstree.CssNode): void => {
    if (node.type === "Comment" || node.type === "Raw") return;
    if (node.type === "Atrule" && node.name === "import" && node.prelude) {
      const address = csstree.generate(node.prelude).match(/^(?:url\(\s*)?["']?([^"')\s]+)/)?.[1];
      if (address) sheet.imports.push(address);
      return;
    }
    if (node.type === "Atrule" && node.name === "property" && node.block && node.prelude) {
      const initial = declarationsOf(node.block, source).find(({ property }) => property === "initial-value");
      if (initial) sheet.initial.set(csstree.generate(node.prelude), initial.value);
      return;
    }
    if (node.type === "Atrule" && node.name === "layer" && !node.block) return;
    if (node.type === "Atrule" && /^(media|supports|layer|scope|container)$/.test(node.name) && node.block) {
      if (node.name !== "media" || mediaMatches(node.prelude ? csstree.generate(node.prelude) : "all")) node.block.children.forEach(visit);
      return;
    }
    if (node.type === "Atrule" && node.name === "charset") return;
    if (node.type === "Atrule" && node.name === "font-face" && node.block) {
      const descriptors = new Map(declarationsOf(node.block, source).map(({ property, value }) => [property, value]));
      const url = descriptors.get("src")?.match(/url\(\s*["']?([^"')]+)["']?\s*\)/)?.[1];
      const family = descriptors.get("font-family");
      if (!url || !family) return;
      sheet.fonts.push({ family: unquote(family), url, weight: descriptors.get("font-weight") ?? "400", style: descriptors.get("font-style") ?? "normal" });
      return;
    }
    if (node.type === "Atrule" && /^(-webkit-)?keyframes$/.test(node.name) && node.block && node.prelude) {
      sheet.keyframes.set(unquote(csstree.generate(node.prelude)), keyframesOf(node.block, source));
      return;
    }
    if (node.type !== "Rule") return notice(`${source}: ignored CSS: ${csstree.generate(node).slice(0, 60)}`);
    if (node.prelude.type !== "SelectorList") return;
    const declarations = declarationsOf(node.block, source);
    node.prelude.children.forEach((full) => {
      const target = splitPseudo(full);
      if (!target) return;
      const { selector, pseudo } = target;
      const add = (chosen: Declaration[], bonus: number) => {
        if (chosen.length) sheet.rules.push({ selector, pseudo, specificity: specificityOf(full) + bonus, order: firstOrder + sheet.rules.length, declarations: chosen, source });
      };
      add(declarations.filter(({ important }) => !important), 0);
      add(declarations.filter(({ important }) => important), 10_000_000);
    });
  };
  root.children.forEach(visit);
  return sheet;
};

export const parseInline = (text: string, source: string): Declaration[] =>
  text ? declarationsOf(csstree.parse(text, { context: "declarationList", parseValue: false }), source) : [];
