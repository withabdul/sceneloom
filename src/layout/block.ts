import { StageNode } from "../dom/node.ts";
import { BLANK, edgesOf, isFloat, isFlowing, isInline, isNarrowest, margin, NARROWEST } from "./boxes.ts";
import { FloatField } from "./floats.ts";
import { layoutLines } from "./lines.ts";
import { layoutSized } from "./sized.ts";
import type { Flow } from "./types.ts";

export interface Surroundings {
  field: FloatField;
  top: number;
}

export const NOTHING_TAKEN = { left: 0, right: 0 };

let surroundings: Surroundings | null = null;

export const layoutBlocks = (node: StageNode, available: number, availableHeight: number | null, isolated: boolean): Flow => {
  const outer = isolated || node.css.containsFloats ? null : surroundings;
  const field = outer?.field ?? new FloatField();
  const above = outer?.top ?? 0;
  try {
    return layoutFlow(node, available, availableHeight, isolated, { field, top: above }, outer === null);
  } finally {
    surroundings = outer;
  }
};

const layoutFlow = (node: StageNode, available: number, availableHeight: number | null, isolated: boolean, around: Surroundings, holds: boolean): Flow => {
  const { field } = around;
  const edges = edgesOf(node.css, available);
  const origin = { x: edges.left, y: edges.top };
  node.runs = [];
  node.fragments = [];
  node.anonymous = [];
  let y = origin.y;
  let width = 0;
  let baseline: number | null = null;
  let pending = 0;
  let marginTop = 0;
  let started = false;
  const children = node.flow.filter(isFlowing);
  const base = Number.isFinite(available) ? available : 0;

  for (let index = 0; index < children.length; ) {
    const child = children[index]!;
    if (isInline(child)) {
      let end = index;
      while (end < children.length && isInline(children[end]!)) end++;
      const group = children.slice(index, end);
      index = end;
      if (!node.css.whiteSpace.startsWith("pre") && group.every((item) => typeof item === "string" && BLANK.test(item))) continue;
      y += pending;
      pending = 0;
      const lines = layoutLines(node, group, { x: origin.x, y }, available, availableHeight, { field, top: around.top + y });
      y += lines.height;
      width = Math.max(width, lines.width);
      baseline = lines.baseline;
      started = true;
      continue;
    }
    const block = child as StageNode;
    index++;
    const left = margin(block.css.margin.left, base);
    const right = margin(block.css.margin.right, base);
    if (block.css.clear !== "none") y = Math.max(y, field.below(block.css.clear) - around.top);
    if (isFloat(block)) {
      surroundings = null;
      layoutSized(block, available - left - right, availableHeight, true);
      const [top, bottom] = [margin(block.css.margin.top, base), margin(block.css.margin.bottom, base)];
      const outerWidth = block.box.width + left + right;
      const room = Number.isFinite(available) ? available : field.left(0, Infinity) + field.right(0, Infinity) + outerWidth;
      const spot = field.place(block.css.float as "left" | "right", outerWidth, block.box.height + top + bottom, around.top + y + pending, room);
      block.box.x = origin.x + spot.x + left;
      block.box.y = spot.y - around.top + top;
      width = Math.max(width, room === available ? 0 : room);
      continue;
    }
    surroundings = { field, top: around.top + y + Math.max(pending, margin(block.css.margin.top, base)) };
    const flow = layoutSized(block, isNarrowest(available) ? NARROWEST : available - left - right, availableHeight, isNarrowest(available));
    if (!started && !isolated && !edges.top) marginTop = flow.marginTop;
    else y += Math.max(pending, flow.marginTop);
    started = true;
    const slack = Number.isFinite(available) ? Math.max(0, available - block.box.width - left - right) : 0;
    const automatic = block.css.margin;
    block.box.x = origin.x + left + (automatic.left ? 0 : automatic.right ? slack : slack / 2);
    block.box.y = y;
    if (flow.baseline !== null) baseline = y + flow.baseline;
    y += block.box.height;
    pending = flow.marginBottom;
    width = Math.max(width, flow.width + left + right);
  }
  const escapes = !isolated && !edges.bottom && node.css.height === "auto";
  if (!escapes) y += pending;
  if (holds) y = Math.max(y, field.below("both"));
  return { width, height: y - origin.y, baseline, marginTop, marginBottom: escapes ? pending : 0 };
};
