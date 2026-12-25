import { Path2D, type SKRSContext2D } from "@napi-rs/canvas";
import { StageNode } from "../dom/node.ts";
import { canvasColor } from "../values.ts";
import { addShape, borderWidth, grown, insetsOf, SIDES } from "./shapes.ts";

export const paintOuterShadows = (context: SKRSContext2D, node: StageNode): void => {
  for (const { x, y, blur, spread, color } of node.css.boxShadow.filter(({ inset }) => !inset).reverse()) {
    const reach = Math.abs(x) + Math.abs(y) + blur * 3 + Math.abs(spread) + 10;
    const outside = new Path2D();
    const area = grown(node, reach);
    outside.rect(area.x, area.y, area.width, area.height);
    addShape(outside, node, grown(node, 0), 0);
    context.save();
    context.clip(outside, "evenodd");
    if (blur) context.filter = `blur(${blur / 2}px)`;
    context.fillStyle = canvasColor(color);
    context.beginPath();
    addShape(context, node, grown(node, spread, x, y), spread);
    context.fill();
    context.restore();
  }
};

export const paintInnerShadows = (context: SKRSContext2D, node: StageNode): void => {
  for (const { x, y, blur, spread, color } of node.css.boxShadow.filter(({ inset }) => inset).reverse()) {
    const reach = Math.abs(x) + Math.abs(y) + blur * 3 + Math.abs(spread) + 10;
    const area = grown(node, reach);
    const ring = new Path2D();
    ring.rect(area.x, area.y, area.width, area.height);
    addShape(ring, node, grown(node, -spread, x, y), -spread);
    context.save();
    context.beginPath();
    addShape(context, node, grown(node, 0), 0);
    context.clip();
    if (blur) context.filter = `blur(${blur / 2}px)`;
    context.fillStyle = canvasColor(color);
    context.fill(ring, "evenodd");
    context.restore();
  }
};

const strokeDashed = (context: SKRSContext2D, color: string, width: number, style: string): void => {
  const dotted = style === "dotted";
  context.strokeStyle = color;
  context.lineWidth = width;
  context.lineCap = dotted ? "round" : "butt";
  context.setLineDash(dotted ? [0, width * 2] : [width * 2, width]);
  context.stroke();
};

export const paintBorder = (context: SKRSContext2D, node: StageNode): void => {
  const { css, box } = node;
  const widths = insetsOf(css);
  if (!SIDES.some((side) => widths[side])) return;
  const colorOf = (side: (typeof SIDES)[number]) => canvasColor(css.border[side].color ?? css.color);
  const uniform = SIDES.every((side) => widths[side] === widths.top && colorOf(side) === colorOf("top") && css.border[side].style === css.border.top.style);
  if (uniform && css.border.top.style !== "solid") {
    const width = widths.top;
    context.save();
    context.beginPath();
    addShape(context, node, grown(node, -width / 2), -width / 2);
    strokeDashed(context, colorOf("top"), width, css.border.top.style);
    context.restore();
    return;
  }
  const ring = new Path2D();
  addShape(ring, node, grown(node, 0), 0);
  const inner = { x: widths.left, y: widths.top, width: box.width - widths.left - widths.right, height: box.height - widths.top - widths.bottom };
  if (inner.width > 0 && inner.height > 0) addShape(ring, node, inner, -Math.max(...SIDES.map((side) => widths[side])));
  if (uniform) {
    context.fillStyle = colorOf("top");
    context.fill(ring, "evenodd");
    return;
  }
  const [w, h] = [box.width, box.height];
  const reach = Math.min(w / (widths.left + widths.right), h / (widths.top + widths.bottom));
  const [l, t, r, b] = [widths.left * reach, widths.top * reach, w - widths.right * reach, h - widths.bottom * reach];
  const quads = { top: [0, 0, w, 0, r, t, l, t], right: [w, 0, w, h, r, b, r, t], bottom: [w, h, 0, h, l, b, r, b], left: [0, h, 0, 0, l, t, l, b] };
  const solid = SIDES.filter((side) => widths[side] && css.border[side].style === "solid");
  for (const color of new Set(solid.map(colorOf))) {
    context.save();
    context.beginPath();
    for (const quad of solid.filter((side) => colorOf(side) === color).map((side) => quads[side])) {
      context.moveTo(quad[0]!, quad[1]!);
      for (let index = 2; index < quad.length; index += 2) context.lineTo(quad[index]!, quad[index + 1]!);
      context.closePath();
    }
    context.clip();
    context.fillStyle = color;
    context.fill(ring, "evenodd");
    context.restore();
  }
  for (const side of SIDES) {
    if (widths[side] && css.border[side].style !== "solid") {
      const width = widths[side];
      const middle = { top: [0, width / 2, w, width / 2], right: [w - width / 2, 0, w - width / 2, h], bottom: [0, h - width / 2, w, h - width / 2], left: [width / 2, 0, width / 2, h] }[side] as [number, number, number, number];
      context.save();
      context.beginPath();
      context.moveTo(middle[0], middle[1]);
      context.lineTo(middle[2], middle[3]);
      strokeDashed(context, colorOf(side), width, css.border[side].style);
      context.restore();
    }
  }
};

export const paintOutline = (context: SKRSContext2D, node: StageNode): void => {
  const { outline, outlineOffset, color, visibility } = node.css;
  const width = borderWidth(outline);
  if (!width || visibility !== "visible") return;
  const reach = outlineOffset + width / 2;
  context.save();
  context.beginPath();
  addShape(context, node, grown(node, reach), reach);
  context.strokeStyle = canvasColor(outline.color ?? color);
  context.lineWidth = width;
  if (outline.style === "dashed") context.setLineDash([width * 2, width]);
  if (outline.style === "dotted") context.setLineDash([width, width]);
  context.stroke();
  context.restore();
};
