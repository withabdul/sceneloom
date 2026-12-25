import { createCanvas, type SKRSContext2D } from "@napi-rs/canvas";
import { StageNode } from "../dom/node.ts";
import { cornerPoints } from "../geometry/bounds.ts";
import type { Matrix } from "../geometry/matrix.ts";
import { affineOf, detailOf, drawWarped, facesAway, flat4, type Matrix4, multiply4, project } from "../geometry/space.ts";
import { contentBounds, fullMatrix } from "./content-bounds.ts";
import { effectsOf, filterOf } from "./filters.ts";
import { holdsDepth, inPaintOrder, paintFlat } from "./node.ts";
import { isShown, localTime } from "./timing.ts";

interface Plane {
  node: StageNode;
  matrix: Matrix4;
  time: number;
  alone: boolean;
  depth: number;
}

const planesOf = (node: StageNode, time: number, parent: Matrix4, planes: Plane[]): void => {
  if (!isShown(node, time)) return;
  const matrix = multiply4(parent, fullMatrix(node));
  const { opacity, filter, clip, blend } = effectsOf(node);
  if (opacity <= 0) return;
  const grouped = opacity < 1 || filter || clip !== "none" || blend !== "source-over" || node.css.overflow === "hidden" || node.css.mask.images.length > 0;
  const spreads = !grouped && holdsDepth(node);
  const { z } = project(matrix, node.box.width / 2, node.box.height / 2);
  planes.push({ node, matrix, time, alone: spreads, depth: z });
  if (!spreads) return;
  const inner = localTime(node, time);
  for (const child of inPaintOrder(node)) planesOf(child, inner, matrix, planes);
};

export const paintSpace = (context: SKRSContext2D, node: StageNode, time: number): void => {
  const { a, b, c, d, e, f } = context.getTransform();
  const planes: Plane[] = [];
  planesOf(node, time, flat4([a, b, c, d, e, f]), planes);
  for (const plane of planes.map((item, index) => ({ item, index })).sort((x, y) => (Math.abs(x.item.depth - y.item.depth) < 0.01 ? x.index - y.index : x.item.depth - y.item.depth)).map(({ item }) => item)) {
    const { css, box } = plane.node;
    if (css.backfaceVisibility === "hidden" && facesAway(plane.matrix, box.width, box.height)) continue;
    const flat = affineOf(plane.matrix);
    context.save();
    if (flat) {
      context.setTransform(...(flat as Matrix));
      paintFlat(context, plane.node, plane.time, plane.alone);
      context.restore();
      continue;
    }
    const bounds = plane.alone ? { left: 0, top: 0, right: box.width, bottom: box.height } : contentBounds(plane.node);
    const { spread } = filterOf(plane.node.animated.get("filter") ?? plane.node.filter, plane.node);
    const area = { left: Math.floor(bounds.left - spread) - 1, top: Math.floor(bounds.top - spread) - 1, right: Math.ceil(bounds.right + spread) + 1, bottom: Math.ceil(bounds.bottom + spread) + 1 };
    const detail = Math.min(detailOf(plane.matrix, cornerPoints(area)), 6000 / Math.max(area.right - area.left, area.bottom - area.top));
    const canvas = createCanvas(Math.max(1, Math.ceil((area.right - area.left) * detail)), Math.max(1, Math.ceil((area.bottom - area.top) * detail)));
    const layer = canvas.getContext("2d");
    layer.setTransform(detail, 0, 0, detail, -area.left * detail, -area.top * detail);
    paintFlat(layer, plane.node, plane.time, plane.alone);
    drawWarped(context, canvas, cornerPoints(area), plane.matrix, detail);
    context.restore();
  }
};
