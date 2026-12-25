import { splitTop } from "../values.ts";
import { every } from "./initial.ts";
import type { PropertyRule } from "./rules.ts";
import { type Border, type Sides, SIDES, TABLE_DISPLAYS } from "./types.ts";

const display: PropertyRule = (read) => {
  const { style, value } = read;
  style.containsFloats = value === "flow-root";
  style.listItem = value === "list-item";
  if (value === "-webkit-box" || value === "flow-root" || value === "list-item") style.display = "block";
  else if (value === "-webkit-inline-box" || value === "inline-table") style.display = "inline-block";
  else style.display = read.choice(...TABLE_DISPLAYS, "block", "inline", "inline-block", "flex", "inline-flex", "grid", "inline-grid", "none");
};

const overflow: PropertyRule = (read) => {
  read.style.overflow = /^(clip|auto|scroll|hidden)/.test(read.value) ? "hidden" : read.choice("visible", "hidden");
};

const borderPart: PropertyRule = (read, property) => {
  const { style } = read;
  const key = property.slice(7) as keyof Border;
  const parsed = read.sides<string | number>((text) => (key === "width" ? read.absolute(text) : key === "color" ? read.color(text) : text));
  style.border = Object.fromEntries(SIDES.map((side) => [side, { ...style.border[side], [key]: parsed[side] }])) as unknown as Sides<Border>;
};

const listStyle: PropertyRule = (read) => {
  for (const word of splitTop(read.value, " ")) {
    if (/^(inside|outside)$/.test(word)) read.style.listInside = word === "inside";
    else if (!word.startsWith("url(")) read.style.listStyle = word;
  }
};

const columns: PropertyRule = (read) => {
  for (const word of splitTop(read.value, " ")) {
    if (/^\d+$/.test(word)) read.style.columnCount = Number(word);
    else if (word !== "auto") read.style.columnWidth = read.absolute(word);
  }
};

const breakInside: PropertyRule = (read) => {
  read.style.unbroken = read.value.startsWith("avoid");
};

export const boxRules: Record<string, PropertyRule> = {
  display,
  visibility: (read) => (read.style.visibility = read.value === "collapse" ? "hidden" : read.choice("visible", "hidden")),
  zoom: () => {},
  position: (read) => (read.style.position = read.value === "sticky" ? "relative" : read.choice("static", "relative", "absolute", "fixed")),
  "box-sizing": (read) => (read.style.boxSizing = read.choice("content-box", "border-box")),
  overflow,
  "overflow-x": overflow,
  "overflow-y": overflow,
  inset: (read) => (read.style.inset = read.sides((text) => read.optional(text))),
  margin: (read) => (read.style.margin = read.sides((text) => read.optional(text))),
  padding: (read) => (read.style.padding = read.sides((text) => read.length(text))),
  border: (read) => (read.style.border = every(read.border())),
  outline: (read) => (read.style.outline = read.border()),
  "outline-width": (read) => (read.style.outline = { ...read.style.outline, width: read.absolute() }),
  "outline-style": (read) => (read.style.outline = { ...read.style.outline, style: read.value }),
  "outline-color": (read) => (read.style.outline = { ...read.style.outline, color: read.color() }),
  "outline-offset": (read) => (read.style.outlineOffset = read.absolute()),
  "border-width": borderPart,
  "border-color": borderPart,
  "border-style": borderPart,
  width: (read) => (read.style.width = read.size()),
  height: (read) => (read.style.height = read.size()),
  "min-width": (read) => (read.style.minWidth = read.limit()),
  "min-height": (read) => (read.style.minHeight = read.limit()),
  "max-width": (read) => (read.style.maxWidth = read.limit()),
  "max-height": (read) => (read.style.maxHeight = read.limit()),
  "aspect-ratio": (read) => {
    const [first = "", second = "1"] = splitTop(read.value, "/");
    read.style.aspectRatio = read.value === "auto" ? null : read.number(first) / read.number(second);
  },
  "z-index": (read) => (read.style.zIndex = read.value === "auto" ? null : read.number()),
  isolation: (read) => (read.style.isolated = read.value === "isolate"),
  "will-change": (read) => (read.style.isolated ||= /transform|opacity|filter|perspective/.test(read.value)),
  "container-type": (read) => (read.style.containerType = read.value),
  container: (read) => (read.style.containerType = splitTop(read.value, "/")[1] ?? "normal"),
  "list-style-type": (read) => (read.style.listStyle = read.value),
  "list-style-position": (read) => (read.style.listInside = read.value === "inside"),
  "list-style": listStyle,
  "border-spacing": (read) => (read.style.borderSpacing = read.absolute(splitTop(read.value, " ")[0]!)),
  "border-collapse": (read) => (read.style.borderCollapse = read.value === "collapse"),
  "table-layout": (read) => (read.style.tableLayout = read.value === "fixed" ? "fixed" : "auto"),
  float: (read) => (read.style.float = read.value === "inline-start" ? "left" : read.value === "inline-end" ? "right" : read.choice("none", "left", "right")),
  clear: (read) => (read.style.clear = read.choice("none", "left", "right", "both")),
  "column-count": (read) => (read.style.columnCount = read.value === "auto" ? null : Number(read.value)),
  "column-width": (read) => (read.style.columnWidth = read.value === "auto" ? null : read.absolute()),
  columns,
  "break-inside": breakInside,
  "page-break-inside": breakInside,
};
