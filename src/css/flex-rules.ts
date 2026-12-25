import type { PropertyRule } from "./rules.ts";
import type { ComputedStyle } from "./types.ts";
import { splitTop } from "../values.ts";

const flexFlow: PropertyRule = (read) => {
  for (const word of read.words) {
    if (word.includes("wrap")) read.style.flexWrap = word as ComputedStyle["flexWrap"];
    else read.style.flexDirection = word as ComputedStyle["flexDirection"];
  }
};

const flex: PropertyRule = (read) => {
  const { style, value } = read;
  const named = { none: "0 0 auto", auto: "1 1 auto", initial: "0 1 auto" }[value];
  const parts = splitTop(named ?? value, " ");
  const numbers = parts.filter((part) => /^[\d.]+$/.test(part)).map(Number);
  const basis = parts.find((part) => !/^[\d.]+$/.test(part));
  style.flexGrow = numbers[0] ?? 1;
  style.flexShrink = numbers[1] ?? 1;
  style.flexBasis = basis === undefined ? { px: 0, percent: 0 } : basis === "auto" ? "auto" : read.length(basis);
};

const gap: PropertyRule = (read) => {
  const { words, style } = read;
  [style.rowGap, style.columnGap] = [read.length(words[0]!), read.length(words[1] ?? words[0]!)];
};

const gridArea: PropertyRule = (read) => {
  const [rowStart = "auto", columnStart = "auto", rowEnd = "auto", columnEnd = "auto"] = splitTop(read.value, "/");
  read.style.gridRow = [read.placement(rowStart), read.placement(rowEnd)];
  read.style.gridColumn = [read.placement(columnStart), read.placement(columnEnd)];
};

export const flexRules: Record<string, PropertyRule> = {
  "flex-direction": (read) => (read.style.flexDirection = read.choice("row", "column", "row-reverse", "column-reverse")),
  "flex-wrap": (read) => (read.style.flexWrap = read.choice("nowrap", "wrap", "wrap-reverse")),
  "flex-flow": flexFlow,
  flex,
  "flex-grow": (read) => (read.style.flexGrow = read.number()),
  "flex-shrink": (read) => (read.style.flexShrink = read.number()),
  "flex-basis": (read) => (read.style.flexBasis = read.value === "auto" ? "auto" : read.length()),
  order: (read) => (read.style.order = read.number()),
  "justify-content": (read) => (read.style.justifyContent = read.align()),
  "align-content": (read) => (read.style.alignContent = read.align()),
  "align-items": (read) => (read.style.alignItems = read.align()),
  "justify-items": (read) => (read.style.justifyItems = read.align()),
  "align-self": (read) => (read.style.alignSelf = read.align()),
  "justify-self": (read) => (read.style.justifySelf = read.align()),
  "place-items": (read) => ([read.style.alignItems, read.style.justifyItems] = [read.align(read.words[0]), read.align(read.words[1] ?? read.words[0])]),
  "place-content": (read) => ([read.style.alignContent, read.style.justifyContent] = [read.align(read.words[0]), read.align(read.words[1] ?? read.words[0])]),
  "place-self": (read) => ([read.style.alignSelf, read.style.justifySelf] = [read.align(read.words[0]), read.align(read.words[1] ?? read.words[0])]),
  gap,
  "grid-gap": gap,
  "row-gap": (read) => (read.style.rowGap = read.length()),
  "column-gap": (read) => (read.style.columnGap = read.length()),
  "grid-template-columns": (read) => (read.style.gridTemplateColumns = read.tracks()),
  "grid-template-rows": (read) => (read.style.gridTemplateRows = read.tracks()),
  "grid-auto-columns": (read) => (read.style.gridAutoColumns = read.tracks()),
  "grid-auto-rows": (read) => (read.style.gridAutoRows = read.tracks()),
  "grid-auto-flow": (read) => (read.style.gridAutoFlow = /^(row|column)?( ?dense)?$/.test(read.value) ? read.value : read.fail()),
  "grid-column": (read) => (read.style.gridColumn = read.placements()),
  "grid-row": (read) => (read.style.gridRow = read.placements()),
  "grid-column-start": (read) => (read.style.gridColumn = [read.placement(), read.style.gridColumn[1]]),
  "grid-column-end": (read) => (read.style.gridColumn = [read.style.gridColumn[0], read.placement()]),
  "grid-row-start": (read) => (read.style.gridRow = [read.placement(), read.style.gridRow[1]]),
  "grid-row-end": (read) => (read.style.gridRow = [read.style.gridRow[0], read.placement()]),
  "grid-area": gridArea,
};
