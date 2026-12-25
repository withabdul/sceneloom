import { isOutOfFlow } from "../css/properties.ts";
import type { ComputedStyle } from "../css/types.ts";
import type { StageChild } from "../dom/types.ts";
import { type Length, resolve } from "../values.ts";

export const NARROWEST = 1e-7;
export const isNarrowest = (width: number): boolean => width > 0 && width <= NARROWEST;
export const margin = (length: Length | null, base: number): number => (length ? resolve(length, base) : 0);
export const isContainer = (css: ComputedStyle): boolean => /flex|grid/.test(css.display);
export const isFloat = (child: StageChild): boolean => typeof child !== "string" && child.css.float !== "none" && !isOutOfFlow(child.css);
export const isInline = (child: StageChild): boolean => typeof child === "string" || (child.css.display.startsWith("inline") && !isFloat(child));
export const isFlowing = (child: StageChild): boolean => typeof child === "string" || (!isOutOfFlow(child.css) && child.css.display !== "none");

export const edgesOf = (css: ComputedStyle, base: number) => {
  const width = Number.isFinite(base) ? base : 0;
  const side = (name: "top" | "right" | "bottom" | "left") => resolve(css.padding[name], width) + (css.border[name].style === "none" ? 0 : css.border[name].width);
  const [top, right, bottom, left] = [side("top"), side("right"), side("bottom"), side("left")];
  return { top, right, bottom, left, horizontal: left + right, vertical: top + bottom };
};

export const BLANK = /^[ \t\r\n\f]*$/;
