import type { SKRSContext2D } from "@napi-rs/canvas";
import { useFont } from "../css/font.ts";
import { isOutOfFlow } from "../css/properties.ts";
import type { StageNode } from "../dom/node.ts";

const GAP = 8;
const ROMAN: [number, string][] = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];

const letters = (value: number): string => (value > 0 ? letters(Math.floor((value - 1) / 26)) + String.fromCharCode(97 + ((value - 1) % 26)) : "");
const roman = (value: number): string => {
  let rest = value;
  return ROMAN.reduce((text, [size, sign]) => {
    const times = Math.floor(rest / size);
    rest -= times * size;
    return text + sign.repeat(times);
  }, "");
};

const NUMBERS: Record<string, (value: number) => string> = {
  decimal: String,
  "decimal-leading-zero": (value) => String(value).padStart(2, "0"),
  "lower-alpha": letters,
  "lower-latin": letters,
  "upper-alpha": (value) => letters(value).toUpperCase(),
  "upper-latin": (value) => letters(value).toUpperCase(),
  "lower-roman": roman,
  "upper-roman": (value) => roman(value).toUpperCase(),
};

const orderOf = (item: StageNode): number => {
  let value = Number(item.parent?.element.attribs.start ?? 1);
  for (const sibling of item.parent?.elements ?? []) {
    if (!sibling.css.listItem) continue;
    if (sibling.element.attribs.value !== undefined) value = Number(sibling.element.attribs.value);
    if (sibling === item) break;
    value++;
  }
  return value;
};

const firstBaseline = (node: StageNode): number | null => {
  if (node.runs[0]) return node.runs[0].baseline;
  for (const child of node.nodes) {
    const inner = child.css.display === "none" || isOutOfFlow(child.css) ? null : firstBaseline(child);
    if (inner !== null) return child.box.y + inner;
  }
  return null;
};

export const paintMarker = (context: SKRSContext2D, item: StageNode, color: string): void => {
  const { css } = item;
  const kind = css.listStyle;
  if (!css.listItem || kind === "none") return;
  context.save();
  useFont(context, css);
  context.textBaseline = "alphabetic";
  context.fillStyle = context.strokeStyle = color;
  const ascent = Math.round(context.measureText("x").fontBoundingBoxAscent);
  const baseline = firstBaseline(item) ?? ascent;
  const quoted = kind.match(/^["'](.*)["']$/s)?.[1];
  const number = NUMBERS[kind];
  if (number || quoted !== undefined) {
    const text = quoted ?? `${number!(orderOf(item))}. `;
    context.fillText(text, css.rtl ? item.box.width : -context.measureText(text).width, baseline);
  } else {
    const reach = (ascent * 2) / 3;
    const size = (reach + 1) / 2;
    const x = css.rtl ? item.box.width + GAP + reach - size : -(reach + GAP);
    const y = baseline - ascent / 2;
    context.beginPath();
    if (kind === "square") context.rect(x, y, size, size);
    else context.ellipse(x + size / 2, y + size / 2, size / 2, size / 2, 0, 0, Math.PI * 2);
    if (kind === "circle") context.stroke();
    else context.fill();
  }
  context.restore();
};
