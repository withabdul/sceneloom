import type { Length } from "../values.ts";

export type Size = Length | "auto" | "max-content" | "min-content";

export type Sides<T> = { top: T; right: T; bottom: T; left: T };

export type Alignment = "start" | "end" | "flex-start" | "flex-end" | "center" | "baseline" | "stretch" | "space-between" | "space-around" | "space-evenly";

export type TrackEdge = Length | "auto" | "min-content" | "max-content" | { fr: number };

export type Track = { min: TrackEdge; max: TrackEdge } | { repeat: number | "auto-fill" | "auto-fit"; tracks: { min: TrackEdge; max: TrackEdge }[] };

export type Placement = "auto" | { line: number } | { span: number };

export type Corner = [horizontal: Length, vertical: Length];

export type Corners = [Corner, Corner, Corner, Corner];

export interface Shadow {
  x: number;
  y: number;
  blur: number;
  spread: number;
  color: string;
  inset: boolean;
}

export interface Border {
  width: number;
  style: string;
  color: string | null;
}

export interface AnimationSpec {
  name: string;
  duration: number;
  delay: number;
  easing: string;
  overall?: string;
  iterations: number;
  direction: string;
  fill: string;
}

export interface ComputedStyle {
  content: string | null;
  display: "block" | "inline" | "inline-block" | "flex" | "inline-flex" | "grid" | "inline-grid" | "none" | TableDisplay;
  containsFloats: boolean;
  listItem: boolean;
  listStyle: string;
  listInside: boolean;
  borderSpacing: number;
  borderCollapse: boolean;
  tableLayout: "auto" | "fixed";
  float: "none" | "left" | "right";
  clear: "none" | "left" | "right" | "both";
  columnCount: number | null;
  columnWidth: number | null;
  unbroken: boolean;
  writing: "across" | "down" | "up";
  visibility: "visible" | "hidden";
  position: "static" | "relative" | "absolute" | "fixed";
  boxSizing: "content-box" | "border-box";
  overflow: "visible" | "hidden";
  inset: Sides<Length | null>;
  margin: Sides<Length | null>;
  padding: Sides<Length>;
  border: Sides<Border>;
  width: Size;
  height: Size;
  minWidth: Length | null;
  minHeight: Length | null;
  maxWidth: Length | null;
  maxHeight: Length | null;
  aspectRatio: number | null;
  outline: Border;
  outlineOffset: number;
  zIndex: number | null;
  isolated: boolean;
  opacity: number;
  filter: string;
  transform: string;
  transformOrigin: string;
  clipPath: string;
  mixBlendMode: string;
  backgroundColor: string | null;
  backgroundImage: string[];
  backgroundSize: string[];
  backgroundPosition: string[];
  backgroundRepeat: string[];
  backgroundClip: "border-box" | "text";
  borderRadius: Corners;
  boxShadow: Shadow[];
  objectFit: "fill" | "contain" | "cover" | "none" | "scale-down";
  objectPosition: string;
  flexDirection: "row" | "column" | "row-reverse" | "column-reverse";
  flexWrap: "nowrap" | "wrap" | "wrap-reverse";
  flexGrow: number;
  flexShrink: number;
  flexBasis: Length | "auto";
  order: number;
  justifyContent: Alignment | null;
  alignContent: Alignment | null;
  alignItems: Alignment | null;
  justifyItems: Alignment | null;
  alignSelf: Alignment | null;
  justifySelf: Alignment | null;
  rowGap: Length;
  columnGap: Length;
  gridTemplateColumns: Track[];
  gridTemplateRows: Track[];
  gridAutoColumns: Track[];
  gridAutoRows: Track[];
  gridAutoFlow: string;
  gridColumn: [Placement, Placement];
  gridRow: [Placement, Placement];
  animations: AnimationSpec[];
  color: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: string;
  fontStyle: string;
  lineHeight: { unit: "number" | "px"; value: number } | "normal";
  letterSpacing: number;
  textAlign: "left" | "center" | "right" | "start" | "end" | "justify";
  rtl: boolean;
  textTransform: "none" | "uppercase" | "lowercase" | "capitalize";
  textShadow: Shadow[];
  textStroke: { width: number; color: string | null };
  whiteSpace: "normal" | "nowrap" | "pre" | "pre-wrap" | "pre-line";
  backdropFilter: string;
  mask: ImageLayers;
  maskMode: string;
  maskComposite: string;
  perspective: number | null;
  perspectiveOrigin: string;
  transformStyle: "flat" | "preserve-3d";
  backfaceVisibility: "visible" | "hidden";
  translate: string;
  rotate: string;
  scale: string;
  offsetPath: string;
  offsetDistance: Length;
  offsetRotate: string;
  textOverflow: string;
  lineClamp: number | null;
  wrapAnywhere: boolean;
  verticalAlign: string;
  textIndent: Length;
  textDecoration: string;
  zoom: number;
  wordSpacing: number;
  fontVariantNumeric: string;
  fontVariantLigatures: string;
  fontVariantCaps: string;
  fontVariationSettings: string;
  fontStretch: string;
  containerType: string;
}

export interface ImageLayers {
  images: string[];
  sizes: string[];
  positions: string[];
  repeats: string[];
}

export interface Declaration {
  important?: boolean;
  property: string;
  value: string;
  source: string;
}

export type Pseudo = "before" | "after";

export interface Rule {
  pseudo: Pseudo | null;
  selector: string;
  specificity: number;
  order: number;
  declarations: Declaration[];
  source: string;
}

export interface FontFace {
  family: string;
  url: string;
  weight: string;
  style: string;
}

export type Keyframes = Map<string, Keyframe[]>;

export interface Keyframe {
  offset: number;
  values: Map<string, string>;
}

export interface StyleSheet {
  imports: string[];
  initial: Map<string, string>;
  rules: Rule[];
  fonts: FontFace[];
  keyframes: Map<string, Keyframe[]>;
}

export const SIDES = ["top", "right", "bottom", "left"] as const;
export const TABLE_DISPLAYS = ["table", "table-caption", "table-header-group", "table-row-group", "table-footer-group", "table-row", "table-cell"] as const;

type TableDisplay = (typeof TABLE_DISPLAYS)[number];
