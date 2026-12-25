import { type Canvas, createCanvas, type SKRSContext2D } from "@napi-rs/canvas";
import type { Shadow } from "../css/types.ts";
import { StageNode } from "../dom/node.ts";
import type { Bounds } from "../geometry/bounds.ts";
import { matrixOf } from "../geometry/transform.ts";
import { notice } from "../notices.ts";
import { parseLength, viewport } from "../values.ts";
import { paintBackground, paintImageLayer } from "./background.ts";
import { contentBounds } from "./content-bounds.ts";
import { filterOf } from "./filters.ts";
import { addShape, grown } from "./shapes.ts";
import { paintRuns } from "./text.ts";

export const layerFor = (bounds: Bounds): { canvas: Canvas; layer: SKRSContext2D; left: number; top: number } | null => {
  const left = Math.floor(bounds.left);
  const top = Math.floor(bounds.top);
  const width = Math.ceil(bounds.right) - left;
  const height = Math.ceil(bounds.bottom) - top;
  if (width <= 0 || height <= 0) return null;
  const canvas = createCanvas(width, height);
  const layer = canvas.getContext("2d");
  layer.translate(-left, -top);
  return { canvas, layer, left, top };
};

export const paintClippedText = (context: SKRSContext2D, node: StageNode): void => {
  const target = layerFor(contentBounds(node));
  if (!target) return;
  const { canvas, layer, left, top } = target;
  paintBackground(layer, node);
  const mask = createCanvas(canvas.width, canvas.height);
  const letters = mask.getContext("2d");
  letters.translate(-left, -top);
  const write = (owner: StageNode) => {
    letters.save();
    const plain = { ...owner.css, textShadow: [] as Shadow[] };
    const { css } = owner;
    owner.css = plain;
    paintRuns(letters, owner, "rgb(0,0,0)");
    owner.css = css;
    letters.restore();
    for (const child of owner.nodes) {
      if (child.css.display === "none") continue;
      letters.save();
      if (child.css.display !== "inline") letters.transform(...matrixOf(child));
      write(child);
      letters.restore();
    }
  };
  write(node);
  layer.globalCompositeOperation = "destination-in";
  layer.drawImage(mask, left, top);
  context.drawImage(canvas, left, top);
};

export const paintBackdrop = (context: SKRSContext2D, node: StageNode, opacity: number): void => {
  const transform = context.getTransform();
  const scale = Math.max(Math.hypot(transform.a, transform.b), Math.hypot(transform.c, transform.d));
  const { filter, spread } = filterOf(node.css.backdropFilter.replace(/blur\(([^()]*|[^()]*\([^()]*\))\)/g, (_, size: string) => `blur(${parseLength(size, { fontSize: node.css.fontSize, viewport }, () => node.fail("unsupported backdrop-filter")).px * scale}px)`), node);
  if (!filter) return;
  const { a, b, c, d, e, f } = transform;
  const { width, height } = node.box;
  const xs = [e, a * width + e, c * height + e, a * width + c * height + e];
  const ys = [f, b * width + f, d * height + f, b * width + d * height + f];
  const left = Math.floor(Math.min(...xs) - spread);
  const top = Math.floor(Math.min(...ys) - spread);
  const wide = Math.ceil(Math.max(...xs) + spread) - left;
  const tall = Math.ceil(Math.max(...ys) + spread) - top;
  if (wide <= 0 || tall <= 0 || wide > 8000 || tall > 8000) return;
  const surface = context.canvas;
  const copy = createCanvas(wide, tall);
  const picture = copy.getContext("2d");
  for (const flipX of [0, -1, 1]) {
    for (const flipY of [0, -1, 1]) {
      if ((flipX === -1 && left >= 0) || (flipX === 1 && left + wide <= surface.width) || (flipY === -1 && top >= 0) || (flipY === 1 && top + tall <= surface.height)) continue;
      picture.setTransform(flipX ? -1 : 1, 0, 0, flipY ? -1 : 1, (flipX === 1 ? surface.width * 2 : 0) - left, (flipY === 1 ? surface.height * 2 : 0) - top);
      picture.drawImage(surface, 0, 0);
    }
  }
  context.save();
  context.beginPath();
  addShape(context, node, grown(node, 0), 0);
  context.clip();
  context.resetTransform();
  context.globalAlpha = Math.min(1, opacity);
  context.filter = filter;
  context.drawImage(copy, left, top);
  context.restore();
};

export const applyMask = (target: { canvas: Canvas; layer: SKRSContext2D; left: number; top: number }, node: StageNode): void => {
  const { mask, maskMode, maskComposite } = node.css;
  const cover = createCanvas(target.canvas.width, target.canvas.height);
  const context = cover.getContext("2d");
  context.setTransform(target.layer.getTransform());
  const area = { x: 0, y: 0, width: node.box.width, height: node.box.height };
  const joins: Record<string, string> = { intersect: "source-in", "source-in": "source-in", exclude: "xor", xor: "xor", subtract: "source-out" };
  for (let index = mask.images.length - 1; index >= 0; index--) {
    if (/^url\(\s*["']?#/.test(mask.images[index]!)) {
      notice(`${node.source}: mask from inline SVG is not drawn: ${mask.images[index]}`);
      return;
    }
    const single = createCanvas(cover.width, cover.height);
    const layer = single.getContext("2d");
    layer.setTransform(target.layer.getTransform());
    layer.beginPath();
    layer.rect(0, 0, area.width, area.height);
    layer.clip();
    paintImageLayer(layer, node, mask, index, area);
    context.save();
    context.resetTransform();
    if (index < mask.images.length - 1) context.globalCompositeOperation = (joins[maskComposite] ?? "source-over") as "source-over";
    context.drawImage(single, 0, 0);
    context.restore();
  }
  if (maskMode === "luminance") {
    const pixels = context.getImageData(0, 0, cover.width, cover.height);
    const { data } = pixels;
    for (let at = 0; at < data.length; at += 4) data[at + 3] = (data[at]! * 0.2125 + data[at + 1]! * 0.7154 + data[at + 2]! * 0.0721) * (data[at + 3]! / 255);
    context.putImageData(pixels, 0, 0);
  }
  target.layer.save();
  target.layer.resetTransform();
  target.layer.globalCompositeOperation = "destination-in";
  target.layer.drawImage(cover, 0, 0);
  target.layer.restore();
};
