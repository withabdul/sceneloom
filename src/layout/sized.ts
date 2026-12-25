import { isOutOfFlow } from "../css/properties.ts";
import type { ComputedStyle } from "../css/types.ts";
import { StageNode } from "../dom/node.ts";
import type { TextRun } from "../dom/types.ts";
import { isTurned } from "../geometry/transform.ts";
import { type Length, resolve } from "../values.ts";
import { layoutBlocks } from "./block.ts";
import { edgesOf, isContainer, margin, NARROWEST } from "./boxes.ts";
import { columnsFor, flowIntoColumns } from "./columns.ts";
import { layoutContainer } from "./flex-grid.ts";
import { layoutTable, lower } from "./table.ts";
import { extentOf } from "./text-metrics.ts";
import type { Flow, Forced } from "./types.ts";

const lineOf = ({ css }: StageNode, { baseline }: TextRun): [number, number] => {
  const { above, below } = extentOf(css);
  return [baseline - above, baseline + below];
};

const layoutColumns = (node: StageNode, available: number, availableHeight: number | null): Flow | null => {
  const gap = node.css.columnGap.px || node.css.columnGap.percent ? resolve(node.css.columnGap, Number.isFinite(available) ? available : 0) : node.css.fontSize;
  const columns = columnsFor(node, available, gap);
  if (!columns) return null;
  const flow = layoutBlocks(node, columns.width, null, true);
  const height = flowIntoColumns(node, edgesOf(node.css, available).top, availableHeight, columns.count, columns.width + gap, lineOf);
  return { ...flow, width: available, height, baseline: null };
};

const turnedCss = (css: ComputedStyle): ComputedStyle => {
  const turn = <T>({ top, right, bottom, left }: Record<"top" | "right" | "bottom" | "left", T>) =>
    css.writing === "up" ? { left: bottom, top: left, right: top, bottom: right } : { left: top, top: right, right: bottom, bottom: left };
  return { ...css, padding: turn(css.padding), border: turn(css.border) };
};

const layoutTurned = (node: StageNode, width: number | undefined, height: number | undefined, available: number | null): Flow => {
  const { css } = node;
  const edges = edgesOf(css, 0);
  node.css = turnedCss(css);
  const arrange = (room: number) => layoutContent(node, room, width === undefined ? null : Math.max(0, width - edges.horizontal), true);
  try {
    let length = height;
    if (length === undefined) {
      const longest = Math.ceil(arrange(Infinity).width) + edges.vertical;
      length = available === null ? longest : Math.min(longest, available);
    }
    const flow = arrange(Math.max(0, length - edges.vertical));
    node.box = { x: 0, y: 0, width: width ?? flow.height + edges.horizontal, height: length };
    return { width: node.box.width, height: length, baseline: null, marginTop: 0, marginBottom: 0 };
  } finally {
    node.css = css;
  }
};

const layoutContent = (node: StageNode, available: number, availableHeight: number | null, isolated: boolean): Flow =>
  isContainer(node.css) ? layoutContainer(node, available, availableHeight) :
  node.css.display === "table" ? layoutTable(node, edgesOf(node.css, available), available, layoutSized) :
  (layoutColumns(node, available, availableHeight) ?? layoutBlocks(node, available, availableHeight, isolated));

const CENTRED = /^(button|input|select)$/;
const clampTo = (value: number, minimum: number | null, maximum: number | null): number => Math.max(Math.min(value, maximum ?? Infinity), minimum ?? 0);

export const layoutSized = (node: StageNode, available: number, availableHeight: number | null, shrinks: boolean, forced: Forced = {}): Flow => {
  const { css } = node;
  const shrink = shrinks || css.display === "table";
  const base = Number.isFinite(available) ? available : 0;
  const edges = edgesOf(css, base);
  const extra = css.boxSizing === "border-box" ? { width: 0, height: 0 } : { width: edges.horizontal, height: edges.vertical };
  const natural = node.naturalSize;
  const isolated = shrink || isOutOfFlow(css) || css.overflow === "hidden" || isContainer(css);
  const ratio = css.aspectRatio ?? (natural && natural.height ? natural.width / natural.height : null);
  const widthLimit = (length: Length | null) => (!length || (forced.item && length.percent) ? null : resolve(length, base) + extra.width);
  const limitWidth = (value: number) => clampTo(value, widthLimit(css.minWidth), widthLimit(css.maxWidth));
  const limitHeight = (value: number) => {
    const read = (length: Length | null) => (!length || (length.percent && availableHeight === null) ? null : resolve(length, availableHeight ?? 0) + extra.height);
    return clampTo(value, read(css.minHeight), read(css.maxHeight));
  };

  let height = forced.height;
  if (height === undefined && typeof css.height === "object" && !forced.item && (!css.height.percent || availableHeight !== null)) height = limitHeight(resolve(css.height, availableHeight ?? 0) + extra.height);
  let width = forced.width;
  const turned = isTurned(node);
  if (turned) {
    const wide = width ?? (typeof css.width === "object" && !forced.item ? limitWidth(resolve(css.width, base) + extra.width) : shrink || !Number.isFinite(available) ? undefined : limitWidth(available));
    width = layoutTurned(node, wide, height, availableHeight).width;
    height ??= node.box.height;
  }
  if (width === undefined) {
    if (typeof css.width === "object" && !forced.item) width = resolve(css.width, base) + extra.width;
    else if (natural || (ratio && height !== undefined)) width = height !== undefined && ratio ? (height - edges.vertical) * ratio + edges.horizontal : natural ? natural.width + edges.horizontal : undefined;
    else if (css.width === "min-content") width = layoutContent(node, NARROWEST, null, isolated).width + edges.horizontal;
    else if (shrink || css.width === "max-content" || !Number.isFinite(available)) {
      const widest = Math.ceil((layoutContent(node, Infinity, null, isolated).width + edges.horizontal) * 64) / 64;
      if (css.width === "max-content" || widest <= available) width = widest;
      else width = Math.max(available, layoutContent(node, NARROWEST, null, isolated).width + edges.horizontal);
    }
    width = limitWidth(width ?? available);
  }
  if (height === undefined && ratio && (natural || css.aspectRatio)) height = limitHeight((width - edges.horizontal) / ratio + edges.vertical);

  const flow = turned ? layoutTurned(node, width, height, availableHeight) : layoutContent(node, Math.max(0, width - edges.horizontal), height === undefined ? null : Math.max(0, height - edges.vertical), isolated);
  height ??= limitHeight(flow.height + edges.vertical);
  if (CENTRED.test(node.tag) && !isContainer(css)) {
    const slack = Math.max(0, height - edges.vertical - flow.height) / 2;
    lower(node, slack);
    if (flow.baseline !== null) flow.baseline += slack;
  }

  node.box = { x: 0, y: 0, width, height };
  node.offset = { x: 0, y: 0 };
  if (css.position === "relative") {
    const { top, right, bottom, left } = css.inset;
    node.offset.y = top ? resolve(top, availableHeight ?? 0) : bottom ? -resolve(bottom, availableHeight ?? 0) : 0;
    node.offset.x = left ? resolve(left, base) : right ? -resolve(right, base) : 0;
  }
  return {
    ...flow,
    width,
    marginTop: Math.max(margin(css.margin.top, base), flow.marginTop),
    marginBottom: Math.max(margin(css.margin.bottom, base), flow.marginBottom),
  };
};
