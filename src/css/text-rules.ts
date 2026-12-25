import type { Fail } from "../values.ts";
import { ValueReader } from "./reader.ts";
import type { PropertyRule } from "./rules.ts";
import { isColor, parseFont } from "./syntax.ts";

const weightOf = (value: string): string | null => ({ bold: "700", bolder: "700", normal: "400", lighter: "300" })[value] ?? (/^[\d.]+$/.test(value) ? value : null);

const contentOf = (value: string, fail: Fail): string | null => {
  if (value === "none" || value === "normal") return null;
  const pieces = value.match(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/gs) ?? [];
  if (!pieces.length || value.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/gs, "").trim()) return fail();
  return pieces.map((piece) => piece.slice(1, -1).replace(/\\([\da-f]{1,6})\s?|\\(.)/gis, (_, code?: string, plain?: string) => (code ? String.fromCodePoint(parseInt(code, 16)) : plain!))).join("");
};

const lineHeight: PropertyRule = (read) => {
  const { style, value } = read;
  if (value === "normal") style.lineHeight = "normal";
  else if (/^(calc|clamp|min|max)\((?!.*\d(px|r?em|%|v|cq))/.test(value)) style.lineHeight = { unit: "number", value: read.number() };
  else if (/^[\d.]+$/.test(value)) style.lineHeight = { unit: "number", value: Number(value) };
  else {
    const parsed = read.length();
    style.lineHeight = { unit: "px", value: parsed.px + (parsed.percent / 100) * style.fontSize };
  }
};

const font: PropertyRule = (read) => {
  const { style, fail, container } = read;
  const parsed = parseFont(read.value);
  if (!parsed) return fail();
  style.fontStyle = parsed.style;
  style.fontWeight = weightOf(parsed.weight) ?? "400";
  style.lineHeight = "normal";
  style.fontFamily = parsed.family;
  if (parsed.lineHeight) lineHeight(new ValueReader(style, parsed.lineHeight, fail, container), "line-height");
};

const fontVariant: PropertyRule = (read) => {
  for (const word of read.words) {
    if (/nums|fractions|ordinal|zero/.test(word)) read.style.fontVariantNumeric = word;
    else if (/caps|unicase/.test(word)) read.style.fontVariantCaps = word;
    else if (/ligatures|none/.test(word)) read.style.fontVariantLigatures = word;
  }
};

const textStroke: PropertyRule = (read) => {
  const width = read.words.find((word) => !isColor(word));
  const stroke = read.words.find((word) => isColor(word));
  read.style.textStroke = { width: width ? read.absolute(width) : 0, color: stroke ? read.color(stroke) : null };
};

const lineClamp: PropertyRule = (read) => (read.style.lineClamp = read.value === "none" ? null : read.number());
const wrapping: PropertyRule = (read) => (read.style.wrapAnywhere = /^(anywhere|break-word|break-all)$/.test(read.value));
const textColor: PropertyRule = (read) => (read.style.color = read.color());
const decoration: PropertyRule = (read) => (read.style.textDecoration = read.value);

export const textRules: Record<string, PropertyRule> = {
  content: (read) => (read.style.content = contentOf(read.value, read.fail)),
  "text-overflow": (read) => (read.style.textOverflow = read.value),
  "line-clamp": lineClamp,
  "-webkit-line-clamp": lineClamp,
  "overflow-wrap": wrapping,
  "word-wrap": wrapping,
  "word-break": wrapping,
  "vertical-align": (read) => (read.style.verticalAlign = /^(baseline|middle|top|bottom|sub|super|text-top|text-bottom)$/.test(read.value) ? read.value : `${read.absolute()}px`),
  "text-indent": (read) => (read.style.textIndent = read.length()),
  "word-spacing": (read) => (read.style.wordSpacing = read.value === "normal" ? 0 : read.absolute()),
  "font-variant-numeric": (read) => (read.style.fontVariantNumeric = read.value),
  "font-variant-ligatures": (read) => (read.style.fontVariantLigatures = read.value),
  "font-variant-caps": (read) => (read.style.fontVariantCaps = read.value),
  "font-variant": fontVariant,
  "font-variation-settings": (read) => (read.style.fontVariationSettings = read.value),
  "font-stretch": (read) => (read.style.fontStretch = read.value),
  color: textColor,
  font,
  "font-family": (read) => (read.style.fontFamily = read.value),
  "font-size": () => {},
  "font-weight": (read) => (read.style.fontWeight = weightOf(read.value) ?? read.fail()),
  "font-style": (read) => (read.style.fontStyle = read.value),
  "line-height": lineHeight,
  "letter-spacing": (read) => (read.style.letterSpacing = read.value === "normal" ? 0 : read.absolute()),
  "text-align": (read) => (read.style.textAlign = read.choice("left", "center", "right", "start", "end", "justify")),
  "writing-mode": (read) => (read.style.writing = /^(vertical|sideways-rl|tb)/.test(read.value) ? "down" : read.value === "sideways-lr" ? "up" : "across"),
  direction: (read) => (read.style.rtl = read.value === "rtl"),
  "text-transform": (read) => (read.style.textTransform = read.choice("none", "uppercase", "lowercase", "capitalize")),
  "text-shadow": (read) => (read.style.textShadow = read.shadows()),
  "-webkit-text-stroke": textStroke,
  "-webkit-text-stroke-width": (read) => (read.style.textStroke = { ...read.style.textStroke, width: read.absolute() }),
  "-webkit-text-stroke-color": (read) => (read.style.textStroke = { ...read.style.textStroke, color: read.color() }),
  "-webkit-text-fill-color": textColor,
  "white-space": (read) => (read.style.whiteSpace = read.choice("normal", "nowrap", "pre", "pre-wrap", "pre-line")),
  "text-decoration": decoration,
  "text-decoration-line": decoration,
};
