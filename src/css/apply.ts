import type { Fail } from "../values.ts";
import { animationRules } from "./animation-rules.ts";
import { boxRules } from "./box-rules.ts";
import { flexRules } from "./flex-rules.ts";
import { paintRules } from "./paint-rules.ts";
import { IGNORED, VECTOR_PROPERTIES } from "./properties.ts";
import { type Room, ValueReader } from "./reader.ts";
import type { PropertyRule } from "./rules.ts";
import { textRules } from "./text-rules.ts";
import type { ComputedStyle, Sides } from "./types.ts";

const RULES = new Map<string, PropertyRule>(Object.entries({ ...boxRules, ...flexRules, ...paintRules, ...textRules, ...animationRules }));
const SIDE_PROPERTY = /^(?:(margin|padding|border)-)?(top|right|bottom|left)(?:-(width|style|color))?$/;

const applySide = (read: ValueReader, group: string | undefined, side: keyof Sides<unknown>, part: string | undefined): void => {
  const { style, value } = read;
  if (!group) style.inset = { ...style.inset, [side]: read.optional() };
  else if (group === "margin") style.margin = { ...style.margin, [side]: read.optional() };
  else if (group === "padding") style.padding = { ...style.padding, [side]: read.length() };
  else if (!part) style.border = { ...style.border, [side]: read.border() };
  else style.border = { ...style.border, [side]: { ...style.border[side], [part]: part === "width" ? read.absolute() : part === "color" ? read.color() : value } };
};

export const applyDeclaration = (style: ComputedStyle, property: string, value: string, fail: Fail, container?: Room): void => {
  const read = new ValueReader(style, value, fail, container);
  const sided = property.match(SIDE_PROPERTY);
  if (sided) return applySide(read, sided[1], sided[2] as keyof Sides<unknown>, sided[3]);
  const rule = RULES.get(property);
  if (rule) rule(read, property);
  else if (!IGNORED.has(property) && !VECTOR_PROPERTIES.has(property)) fail();
};
