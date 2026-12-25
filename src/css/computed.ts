import * as csstree from "css-tree";
import { SceneError } from "../errors.ts";
import { notice } from "../notices.ts";
import { type Fail, parseLength, px, ROOT_FONT_SIZE, splitTop, viewport } from "../values.ts";
import { applyDeclaration } from "./apply.ts";
import { HEADINGS, initialStyle } from "./initial.ts";
import type { Room } from "./reader.ts";
import { parseFont } from "./syntax.ts";
import type { ComputedStyle, Declaration } from "./types.ts";

const LOGICAL: Record<string, string[]> = {
  "padding-inline": ["padding-left", "padding-right"], "padding-block": ["padding-top", "padding-bottom"],
  "margin-inline": ["margin-left", "margin-right"], "margin-block": ["margin-top", "margin-bottom"],
  "inset-inline": ["left", "right"], "inset-block": ["top", "bottom"],
  "padding-inline-start": ["padding-left"], "padding-inline-end": ["padding-right"], "padding-block-start": ["padding-top"], "padding-block-end": ["padding-bottom"],
  "margin-inline-start": ["margin-left"], "margin-inline-end": ["margin-right"], "margin-block-start": ["margin-top"], "margin-block-end": ["margin-bottom"],
  "inset-inline-start": ["left"], "inset-inline-end": ["right"], "inset-block-start": ["top"], "inset-block-end": ["bottom"],
  "inline-size": ["width"], "block-size": ["height"], "min-inline-size": ["min-width"], "max-inline-size": ["max-width"],
};

export const computeStyle = (tag: string, parent: ComputedStyle | null, declarations: Declaration[], container?: Room): ComputedStyle => {
  const style = initialStyle(tag, parent);
  const inheritedSize = parent?.fontSize ?? ROOT_FONT_SIZE;
  const zoom = declarations.findLast(({ property }) => property === "zoom")?.value;
  if (zoom) {
    const own = zoom.endsWith("%") ? parseFloat(zoom) / 100 : Number(zoom);
    if (own > 0) {
      style.zoom *= own;
      style.fontSize *= own;
    }
  }
  const failure = ({ property, value, source }: Declaration): Fail => () => {
    throw new SceneError(source, `CSS not drawn: "${property}: ${value}" on <${tag}>`);
  };
  const attempt = (declaration: Declaration, work: () => void): void => {
    try {
      work();
    } catch (error) {
      if (!(error instanceof SceneError)) throw error;
      const known = csstree.lexer.matchProperty(declaration.property, declaration.value);
      if (known.matched || !known.error || declaration.property.startsWith("-webkit-")) notice(error.message);
    }
  };
  for (const declaration of declarations) {
    const text = declaration.property === "font-size" ? declaration.value : declaration.property === "font" ? parseFont(declaration.value)?.size : undefined;
    if (!text || text === "inherit") continue;
    attempt(declaration, () => {
      const parsed = parseLength(text, { fontSize: inheritedSize, viewport, container }, failure(declaration));
      style.fontSize = parsed.px * (/[\d.]em$/.test(text) ? 1 : style.zoom) + (parsed.percent / 100) * inheritedSize;
    });
  }
  const margin = tag === "p" || tag === "blockquote" || tag === "ul" || tag === "ol" ? 1 : HEADINGS[tag]?.[1];
  if (margin) style.margin = { ...style.margin, top: px(margin * style.fontSize), bottom: px(margin * style.fontSize) };
  for (const declaration of declarations) {
    if (declaration.value === "inherit") {
      const key = declaration.property.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase()) as keyof ComputedStyle;
      if (parent && key in parent) Object.assign(style, { [key]: parent[key] });
      continue;
    }
    if (declaration.value === "initial" || declaration.value === "unset" || declaration.value === "revert") {
      const key = declaration.property.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase()) as keyof ComputedStyle;
      const fresh = initialStyle(tag, declaration.value === "initial" ? null : parent);
      if (key in fresh && key !== "fontSize") Object.assign(style, { [key]: fresh[key] });
      continue;
    }
    const pair = LOGICAL[declaration.property];
    if (pair) {
      const [first = "", second = first] = splitTop(declaration.value, " ");
      attempt(declaration, () => pair.forEach((property, index) => applyDeclaration(style, property, pair.length === 1 ? declaration.value : index ? second : first, failure(declaration), container)));
      continue;
    }
    attempt(declaration, () => applyDeclaration(style, declaration.property, declaration.value, failure(declaration), container));
  }
  return style;
};
