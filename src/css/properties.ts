import type { ComputedStyle } from "./types.ts";

export const INHERITED = new Set([
  "color", "font", "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-align",
  "text-transform", "text-shadow", "white-space", "visibility", "-webkit-text-stroke", "-webkit-text-stroke-width", "-webkit-text-stroke-color",
  "overflow-wrap", "word-break", "text-indent", "zoom", "word-spacing", "font-variant-numeric", "font-variant-ligatures", "font-variant-caps", "font-variant", "font-variation-settings", "font-stretch",
]);

export const IGNORED = new Set([
  "pointer-events", "user-select", "-webkit-user-select", "text-rendering", "-webkit-font-smoothing", "-moz-osx-font-smoothing",
  "font-display", "cursor", "text-wrap", "text-wrap-style", "text-wrap-mode", "tab-size", "hyphens", "line-break", "font-optical-sizing", "font-variant-east-asian", "text-underline-offset", "text-decoration-thickness", "text-decoration-color", "text-decoration-style", "offset-anchor", "mask-clip", "mask-origin", "-webkit-mask-clip", "mask-type", "print-color-adjust", "-webkit-print-color-adjust", "background-origin", "background-attachment", "contain", "image-rendering", "font-feature-settings", "font-kerning",
  "scroll-behavior", "color-scheme", "container-name", "touch-action", "appearance", "-webkit-appearance", "resize", "caret-color", "accent-color",
  "transition", "transition-property", "transition-duration", "transition-delay", "transition-timing-function", "transition-behavior", 
  "-webkit-tap-highlight-color", "-webkit-box-orient", "font-synthesis", "forced-color-adjust", "text-size-adjust", "-webkit-text-size-adjust", "scrollbar-width", "orphans", "widows", "content-visibility",
]);

export const VECTOR_PROPERTIES = new Set(["fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset", "paint-order", "vector-effect", "stop-color", "stop-opacity"]);

export const isOutOfFlow = ({ position }: ComputedStyle): boolean => position === "absolute" || position === "fixed";
