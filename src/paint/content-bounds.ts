import { StageNode } from "../dom/node.ts";
import { type Bounds, union } from "../geometry/bounds.ts";
import { type Matrix4, multiply4, project } from "../geometry/space.ts";
import { hasDepth, matrix4Of, matrixOf, perspectiveOf } from "../geometry/transform.ts";
import { filterOf, reachOf } from "./filters.ts";
import { borderWidth } from "./shapes.ts";

export const fullMatrix = (node: StageNode): Matrix4 => {
  const view = perspectiveOf(node.parent);
  return view ? multiply4(view, matrix4Of(node)) : matrix4Of(node);
};

export const contentBounds = (node: StageNode): Bounds => {
  const { css, box } = node;
  let bounds: Bounds = { left: 0, top: 0, right: box.width, bottom: box.height };
  for (const { x, y, blur, spread, inset } of css.boxShadow) {
    if (inset) continue;
    const reach = blur * 1.5 + spread;
    bounds = union(bounds, { left: x - reach, top: y - reach, right: box.width + x + reach, bottom: box.height + y + reach });
  }
  if (borderWidth(css.outline)) {
    const reach = Math.max(0, css.outlineOffset + css.outline.width);
    bounds = union(bounds, { left: -reach, top: -reach, right: box.width + reach, bottom: box.height + reach });
  }
  if (node.spill) bounds = union(bounds, { left: -box.width * node.spill, top: -box.height * node.spill, right: box.width * (1 + node.spill), bottom: box.height * (1 + node.spill) });
  if (css.overflow === "hidden") return bounds;
  const glow = Math.max(0, css.textStroke.width, ...css.textShadow.map(({ x, y, blur }) => Math.max(Math.abs(x), Math.abs(y)) + blur * 1.5));
  for (const run of node.runs) {
    const overhang = css.fontSize * 0.3 + glow;
    bounds = union(bounds, { left: run.x - overhang, top: run.baseline - run.ascent - overhang, right: run.x + run.width + overhang, bottom: run.baseline + run.descent + overhang });
  }
  for (const child of [...node.nodes, ...node.anonymous]) {
    if (child.css.display === "none") continue;
    const deep = hasDepth(child) ? fullMatrix(child) : null;
    const [a, b, c, d, e, f] = deep ? [1, 0, 0, 1, 0, 0] : matrixOf(child);
    const inner = reachOf(child, contentBounds(child));
    const { spread } = filterOf(child.animated.get("filter") ?? child.filter, child);
    for (const [x, y] of [[inner.left, inner.top], [inner.right, inner.top], [inner.left, inner.bottom], [inner.right, inner.bottom]] as const) {
      const placed = deep && project(deep, x, y);
      const px = placed ? Math.max(-8000, Math.min(8000, placed.x)) : a * x + c * y + e;
      const py = placed ? Math.max(-8000, Math.min(8000, placed.y)) : b * x + d * y + f;
      bounds = union(bounds, { left: px - spread, top: py - spread, right: px + spread, bottom: py + spread });
    }
  }
  return bounds;
};
