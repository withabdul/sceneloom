import { Path2D, type SKRSContext2D } from "@napi-rs/canvas";
import type { Border, ComputedStyle } from "../css/types.ts";
import { StageNode } from "../dom/node.ts";
import { resolve } from "../values.ts";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

type Radii = { x: number; y: number }[];

export const SIDES = ["top", "right", "bottom", "left"] as const;
export const borderWidth = (border: Border): number => (/none|hidden/.test(border.style) ? 0 : border.width);

export const insetsOf = (css: ComputedStyle) => ({
  top: borderWidth(css.border.top),
  right: borderWidth(css.border.right),
  bottom: borderWidth(css.border.bottom),
  left: borderWidth(css.border.left),
});

const radiiOf = ({ css, box }: StageNode): Radii => {
  const radii = css.borderRadius.map(([x, y]) => ({ x: resolve(x, box.width), y: resolve(y, box.height) }));
  const [a, b, c, d] = radii as [Radii[0], Radii[0], Radii[0], Radii[0]];
  const fit = Math.min(1, box.width / (a!.x + b!.x || 1), box.width / (c!.x + d!.x || 1), box.height / (a!.y + d!.y || 1), box.height / (b!.y + c!.y || 1));
  const rounded = radii.some(({ x, y }) => x || y);
  return radii.map(({ x, y }) => (rounded && x > 0 && y > 0 ? { x: x * fit, y: y * fit } : { x: 0, y: 0 }));
};

export const addShape = (path: SKRSContext2D | Path2D, node: StageNode, rect: Rect, grow: number): void => {
  const width = Math.max(0, rect.width);
  const height = Math.max(0, rect.height);
  const radii = radiiOf(node).map(({ x, y }) => (x && y ? { x: Math.max(0, x + grow), y: Math.max(0, y + grow) } : { x: 0, y: 0 }));
  if (radii.some(({ x, y }) => x || y)) path.roundRect(rect.x, rect.y, width, height, radii);
  else path.rect(rect.x, rect.y, width, height);
};

export const grown = ({ box }: StageNode, by: number, x = 0, y = 0): Rect => ({ x: x - by, y: y - by, width: box.width + by * 2, height: box.height + by * 2 });

export const clipToPadding = (context: SKRSContext2D, node: StageNode): void => {
  const { top, right, bottom, left } = insetsOf(node.css);
  context.beginPath();
  addShape(context, node, { x: left, y: top, width: node.box.width - left - right, height: node.box.height - top - bottom }, -Math.max(top, right, bottom, left));
  context.clip();
};
