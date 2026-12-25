import type { Length } from "../values.ts";
import type { Tweenable } from "./types.ts";

export const UNITLESS = new Set(["opacity", "z-index", "flex-grow", "flex-shrink", "order", "line-height", "font-weight", "aspect-ratio"]);
export const PAINT_ONLY = new Set(["perspective", "perspective-origin", "backdrop-filter", "-webkit-backdrop-filter", "mask-image", "-webkit-mask-image", "mask-position", "-webkit-mask-position", "mask-size", "-webkit-mask-size", "offset-distance", "transform-style", "backface-visibility", "background-position-x", "background-position-y", "pointer-events", "will-change", "-webkit-text-fill-color", "translate", "rotate", "scale", "color", "background", "background-color", "background-image", "background-size", "background-position", "box-shadow", "text-shadow", "border-radius", "border-color", "clip-path", "object-position", "z-index", "visibility", "mix-blend-mode", "-webkit-text-stroke", "outline", "outline-width", "outline-color", "outline-style", "outline-offset"]);
export const TWEENABLE = [
  "width", "height", "min-width", "min-height", "max-width", "max-height", "top", "right", "bottom", "left", "inset",
  "margin", "margin-top", "margin-right", "margin-bottom", "margin-left", "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "color", "background", "background-color", "background-image", "background-size", "background-position", "border", "border-color", "border-width", "border-radius",
  "border-top", "border-right", "border-bottom", "border-left", "box-shadow", "text-shadow", "clip-path", "font-size", "font-weight", "letter-spacing", "line-height",
  "perspective", "perspective-origin", "backdrop-filter", "-webkit-backdrop-filter", "mask-image", "-webkit-mask-image", "mask-position", "-webkit-mask-position", "mask-size", "-webkit-mask-size", "offset-distance", "font-variation-settings", "word-spacing", "zoom", "text-indent", "transform-style", "backface-visibility", "background-position-x", "background-position-y", "border-top-left-radius", "border-top-right-radius", "border-bottom-left-radius", "border-bottom-right-radius", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "border-top-width", "border-right-width", "border-bottom-width", "border-left-width", "flex", "flex-shrink", "order", "font-family", "text-transform", "pointer-events", "will-change", "-webkit-text-fill-color", "-webkit-text-stroke", "grid-template-columns", "grid-template-rows", "padding-inline", "padding-block",
  "display", "visibility", "z-index", "gap", "row-gap", "column-gap", "flex-grow", "flex-basis", "object-position", "white-space", "text-align", "overflow", "mix-blend-mode", "outline", "outline-width", "outline-color", "outline-offset",
];

export const STYLES = new Set([...TWEENABLE, "opacity", "transform", "transform-origin", "filter", "translate", "rotate", "scale"]);

export const toKebab = (name: string): string => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`).replace(/^webkit-/, "-webkit-");

export const toCamel = (name: string): string => name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());

export const tweenLength = (length: Length): Tweenable => (length.percent ? (length.px ? `calc(${length.percent}% + ${length.px}px)` : `${length.percent}%`) : length.px);
