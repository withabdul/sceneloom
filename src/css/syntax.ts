import * as csstree from "css-tree";
import { splitTop } from "../values.ts";

export const unquote = (text: string): string => text.trim().replace(/^["']|["']$/g, "");

export const isColor = (value: string): boolean => /^currentcolor$/i.test(value) || /^color-mix\(/i.test(value) || Boolean(csstree.lexer.match("<color>", value).matched);

export const parseFont = (value: string): { style: string; weight: string; size: string; lineHeight: string | null; family: string } | null => {
  const words = splitTop(value.replace(/\s*\/\s*/g, "/"), " ");
  const at = words.findIndex((word) => /^([\d.]+(px|r?em|%|v[wh]|vmin|vmax|cq\w+|pt)|(calc|clamp|min|max)\(.*\)|(xx?-)?(small|large)|medium)(\/|$)/i.test(word));
  if (at < 0 || at === words.length - 1) return null;
  const before = words.slice(0, at);
  const [size = "", lineHeight = null] = splitTop(words[at]!, "/");
  return {
    style: before.find((word) => /^(italic|oblique)$/.test(word)) ?? "normal",
    weight: before.find((word) => /^(\d{1,4}|bold|bolder|lighter)$/.test(word)) ?? "400",
    size: { "xx-small": "9px", "x-small": "10px", small: "13px", medium: "16px", large: "18px", "x-large": "24px", "xx-large": "32px" }[size] ?? size,
    lineHeight,
    family: words.slice(at + 1).join(" "),
  };
};
