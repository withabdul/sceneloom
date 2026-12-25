import { faceFor } from "../fonts/faces.ts";
import type { ComputedStyle } from "./types.ts";

export const fontOf = (style: ComputedStyle): string => `${style.fontStyle} ${style.fontWeight} ${style.fontSize}px ${faceFor(style.fontFamily, style.fontWeight, style.fontStyle).family}`;

export const variationOf = (style: ComputedStyle): string => {
  if (!faceFor(style.fontFamily, style.fontWeight, style.fontStyle).variable || style.fontVariationSettings.includes("wght")) return style.fontVariationSettings;
  const weight = `"wght" ${{ normal: 400, bold: 700 }[style.fontWeight] ?? style.fontWeight}`;
  return style.fontVariationSettings === "normal" ? weight : `${style.fontVariationSettings}, ${weight}`;
};

interface FontContext {
  font: string;
  letterSpacing: string;
  wordSpacing: string;
  fontVariantNumeric?: string;
  fontVariantLigatures?: string;
  fontVariantCaps?: string;
  fontVariationSettings?: string;
  fontStretch?: string;
}

export const useFont = (target: object, style: ComputedStyle): void => {
  const context = target as FontContext;
  context.font = fontOf(style);
  context.letterSpacing = `${style.letterSpacing}px`;
  for (const [name, value] of [["wordSpacing", `${style.wordSpacing}px`], ["fontVariantNumeric", style.fontVariantNumeric], ["fontVariantLigatures", style.fontVariantLigatures], ["fontVariantCaps", style.fontVariantCaps], ["fontVariationSettings", variationOf(style)], ["fontStretch", style.fontStretch]] as const) {
    if (context[name] !== value) context[name] = value;
  }
};
