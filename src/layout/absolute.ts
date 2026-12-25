import { isOutOfFlow } from "../css/properties.ts";
import type { Alignment } from "../css/types.ts";
import { StageNode } from "../dom/node.ts";
import { type Length, resolve } from "../values.ts";
import { edgesOf, isContainer, margin } from "./boxes.ts";
import { layoutSized } from "./sized.ts";
import type { Forced } from "./types.ts";

const offsetWithin = (node: StageNode, ancestor: StageNode): { x: number; y: number } => {
  const offset = { x: 0, y: 0 };
  for (let current: StageNode | null = node; current && current !== ancestor; current = current.parent) {
    offset.x += current.box.x;
    offset.y += current.box.y;
  }
  return offset;
};

const placeAbsolute = (node: StageNode, container: StageNode): void => {
  const { css } = node;
  const borders = (side: "top" | "right" | "bottom" | "left") => (container.css.border[side].style === "none" ? 0 : container.css.border[side].width);
  const width = container.box.width - borders("left") - borders("right");
  const height = container.box.height - borders("top") - borders("bottom");
  const edge = (length: Length | null, base: number): number | null => (length ? resolve(length, base) : null);
  const left = edge(css.inset.left, width);
  const right = edge(css.inset.right, width);
  const top = edge(css.inset.top, height);
  const bottom = edge(css.inset.bottom, height);
  const outer = { left: margin(css.margin.left, width), right: margin(css.margin.right, width), top: margin(css.margin.top, width), bottom: margin(css.margin.bottom, width) };
  const forced: Forced = {};
  const replaced = node.naturalSize !== null;
  if (css.width === "auto" && !replaced && !css.aspectRatio && left !== null && right !== null) forced.width = width - left - right - outer.left - outer.right;
  if (css.height === "auto" && !replaced && !css.aspectRatio && top !== null && bottom !== null) forced.height = height - top - bottom - outer.top - outer.bottom;
  const automatic = typeof css.width !== "object" && forced.width === undefined;
  layoutSized(node, automatic ? width - (left ?? 0) - (right ?? 0) - outer.left - outer.right : width, height, true, forced);
  if (automatic && css.maxWidth?.percent) layoutSized(node, width, height, true, { ...forced, width: Math.min(node.box.width, resolve(css.maxWidth, width)) });
  const parentOffset = offsetWithin(node.parent!, container);
  const start = { x: parentOffset.x - borders("left"), y: parentOffset.y - borders("top") };
  const place = (near: number | null, far: number | null, total: number, size: number, before: Length | null, after: Length | null, marginBefore: number, marginAfter: number, fallback: number) => {
    if (near !== null && far !== null && (!before || !after)) {
      const slack = Math.max(0, total - near - far - size - marginBefore - marginAfter);
      return near + marginBefore + (before ? 0 : after ? slack : slack / 2);
    }
    return near !== null ? near + marginBefore : far !== null ? total - far - marginAfter - size : fallback + marginBefore;
  };
  const parentEdges = edgesOf(node.parent!.css, width);
  const centred = isContainer(node.parent!.css) ? staticInContainer(node, node.parent!) : { x: parentEdges.left, y: parentEdges.top };
  node.box.x = place(left, right, width, node.box.width, css.margin.left, css.margin.right, outer.left, outer.right, start.x + centred.x) - start.x;
  node.box.y = place(top, bottom, height, node.box.height, css.margin.top, css.margin.bottom, outer.top, outer.bottom, start.y + centred.y) - start.y;
};

const staticInContainer = (node: StageNode, parent: StageNode): { x: number; y: number } => {
  const edges = edgesOf(parent.css, parent.box.width);
  const row = parent.css.display.includes("grid") || parent.css.flexDirection.startsWith("row");
  const main = parent.css.display.includes("grid") ? (node.css.justifySelf ?? parent.css.justifyItems) : parent.css.justifyContent;
  const cross = node.css.alignSelf ?? parent.css.alignItems;
  const [horizontal, vertical] = row ? [main, cross] : [cross, main];
  const place = (name: Alignment | null, room: number) => (name === "center" ? room / 2 : name === "end" || name === "flex-end" ? room : 0);
  return {
    x: edges.left + place(horizontal, parent.box.width - edges.horizontal - node.box.width),
    y: edges.top + place(vertical, parent.box.height - edges.vertical - node.box.height),
  };
};

export const placeDescendants = (node: StageNode, container: StageNode, root: StageNode): void => {
  for (const child of node.nodes) {
    if (child.css.display === "none") continue;
    if (isOutOfFlow(child.css)) placeAbsolute(child, child.css.position === "fixed" ? root : container);
    const holds = child.css.position !== "static" || child.css.transform !== "none" || child.css.filter !== "none" || child.css.perspective !== null || child.css.backdropFilter !== "none" || child.css.containerType !== "normal";
    placeDescendants(child, holds ? child : container, root);
  }
};
