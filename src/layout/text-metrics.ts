import { createCanvas } from "@napi-rs/canvas";
import { fontOf, useFont, variationOf } from "../css/font.ts";
import type { ComputedStyle } from "../css/types.ts";
import type { Extent } from "./types.ts";

const measuring = createCanvas(1, 1).getContext("2d");
const metricsCache = new Map<string, { ascent: number; descent: number }>();
const fontKeys = new WeakMap<ComputedStyle, string>();
const widths = new Map<string, number>();

const fontKeyOf = (style: ComputedStyle): string => {
  let key = fontKeys.get(style);
  if (!key) fontKeys.set(style, (key = [fontOf(style), style.letterSpacing, style.wordSpacing, style.fontVariantNumeric, style.fontVariantLigatures, style.fontVariantCaps, variationOf(style), style.fontStretch].join("|")));
  return key;
};

export const measureText = (text: string, style: ComputedStyle): number => {
  const key = `${fontKeyOf(style)}\n${text}`;
  const known = widths.get(key);
  if (known !== undefined) return known;
  useFont(measuring, style);
  const { width } = measuring.measureText(text);
  if (widths.size > 50_000) widths.clear();
  widths.set(key, width);
  return width;
};

export const metricsOf = (style: ComputedStyle): { ascent: number; descent: number } => {
  const font = fontKeyOf(style);
  const cached = metricsCache.get(font);
  if (cached) return cached;
  useFont(measuring, style);
  const { fontBoundingBoxAscent, fontBoundingBoxDescent } = measuring.measureText("x");
  const metrics = { ascent: Math.round(fontBoundingBoxAscent), descent: Math.round(fontBoundingBoxDescent) };
  metricsCache.set(font, metrics);
  return metrics;
};

export const extentOf = (style: ComputedStyle): Extent => {
  const { ascent, descent } = metricsOf(style);
  const content = ascent + descent;
  const height = style.lineHeight === "normal" ? content : style.lineHeight.unit === "px" ? style.lineHeight.value : style.lineHeight.value * style.fontSize;
  const leading = (height - content) / 2;
  return { above: ascent + leading, below: descent + leading };
};

export const transformText = (text: string, { textTransform }: ComputedStyle): string => {
  if (textTransform === "uppercase") return text.toUpperCase();
  if (textTransform === "lowercase") return text.toLowerCase();
  return textTransform === "capitalize" ? text.replace(/^\p{L}/u, (letter) => letter.toUpperCase()) : text;
};
