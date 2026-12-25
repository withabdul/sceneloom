import type { SKRSContext2D } from "@napi-rs/canvas";
import { StageNode } from "../dom/node.ts";
import { drawableOf } from "../dom/surface.ts";
import { hasDepth, isTurned, matrixOf, turnOf } from "../geometry/transform.ts";
import { canvasColor } from "../values.ts";
import { applySvgFilter } from "../vector/svg-filter.ts";
import { paintBackground } from "./background.ts";
import { clipTo } from "./clip-path.ts";
import { contentBounds } from "./content-bounds.ts";
import { paintBorder, paintInnerShadows, paintOuterShadows, paintOutline } from "./decoration.ts";
import { effectsOf, reachOf, svgFiltersOf } from "./filters.ts";
import { applyMask, layerFor, paintBackdrop, paintClippedText } from "./layers.ts";
import { paintMarker } from "./list-marker.ts";
import { paintPicture, paintPlayer } from "./picture.ts";
import { clipToPadding } from "./shapes.ts";
import { paintSpace } from "./space.ts";
import { blendsInside, isRaised, levelOf, raisedIn, startsContext } from "./stacking.ts";
import { paintRuns } from "./text.ts";
import { isShown, localTime } from "./timing.ts";

export const inPaintOrder = (node: StageNode): StageNode[] => {
  const layer = (child: StageNode) => levelOf(child) * 2 + (child.css.position === "static" ? 0 : 1);
  return [...node.nodes, ...node.anonymous].sort((a, b) => layer(a) - layer(b));
};

const paintDecoration = (context: SKRSContext2D, node: StageNode): void => {
  if (node.css.boxShadow.length) paintOuterShadows(context, node);
  if (node.css.backgroundClip === "text") paintClippedText(context, node);
  else paintBackground(context, node);
  if (node.css.boxShadow.length) paintInnerShadows(context, node);
  paintBorder(context, node);
};

const paintFragments = (context: SKRSContext2D, node: StageNode): void => {
  const { box } = node;
  for (const [index, fragment] of node.fragments.entries()) {
    const hidden = fragment.height * 2;
    const [before, after] = [index ? hidden : 0, index < node.fragments.length - 1 ? hidden : 0];
    const [reachLeft, reachRight] = [before ? 0 : hidden, after ? 0 : hidden];
    context.save();
    context.beginPath();
    context.rect(fragment.x - reachLeft, fragment.y - hidden, fragment.width + reachLeft + reachRight, fragment.height + hidden * 2);
    context.clip();
    context.translate(fragment.x - before, fragment.y);
    node.box = { ...box, width: fragment.width + before + after, height: fragment.height };
    paintDecoration(context, node);
    context.restore();
  }
  node.box = box;
};

const paintRaised = (context: SKRSContext2D, node: StageNode, through: StageNode[], time: number): void => {
  context.save();
  let clock = time;
  for (const holder of through) {
    if (!isShown(holder, clock)) return context.restore();
    context.transform(...matrixOf(holder));
    if (holder.css.overflow === "hidden") clipToPadding(context, holder);
    clock = localTime(holder, clock);
  }
  paintNode(context, node, clock);
  context.restore();
};

const paintContent = (context: SKRSContext2D, node: StageNode, time: number, alone = false): void => {
  const { css, box } = node;
  const shown = css.visibility === "visible";
  if (shown) {
    if (node.fragments.length > 1 && css.backgroundClip !== "text") paintFragments(context, node);
    else paintDecoration(context, node);
  }
  paintOutline(context, node);
  if (css.overflow === "hidden") clipToPadding(context, node);
  if (shown) {
    const picture = node.canvas ? drawableOf(node.canvas) : (node.snapshot ?? node.image);
    if (picture && box.width > 0 && box.height > 0) paintPicture(context, node, picture);
    for (const player of node.players) paintPlayer(context, node, player);
  }
  const inner = localTime(node, time);
  const children = alone || node.tag === "canvas" ? [] : inPaintOrder(node).filter((child) => !isRaised(child));
  const raised = children.length && (startsContext(node) || "_gsap" in node || node.compositionId !== null) ? raisedIn(node) : [];
  const items = [
    ...children.map((child, index) => ({ layer: levelOf(child), index, draw: () => paintNode(context, child, inner) })),
    ...raised.map(({ node: child, through }, index) => ({ layer: levelOf(child), index: children.length + index, draw: () => paintRaised(context, child, through, inner) })),
  ].sort((a, b) => a.layer - b.layer || a.index - b.index);
  for (const { draw } of items.filter(({ layer }) => layer < 0)) draw();
  if (shown) {
    context.save();
    if (isTurned(node)) context.transform(...turnOf(node));
    paintMarker(context, node, canvasColor(css.color));
    paintRuns(context, node, node.formText?.color ?? css.color);
    context.restore();
  }
  for (const { draw } of items.filter(({ layer }) => layer >= 0)) draw();
};

export const paintFlat = (context: SKRSContext2D, node: StageNode, time: number, alone = false): void => {
  const { filter, spread, opacity, clip, blend } = effectsOf(node);
  if (opacity <= 0) return;
  const masked = node.css.mask.images.length > 0;
  if (clip !== "none") clipTo(context, node, clip);
  if (node.css.backdropFilter !== "none") paintBackdrop(context, node, opacity);
  const svgFilters = svgFiltersOf(node);
  if (filter || spread || opacity < 1 || blend !== "source-over" || masked || svgFilters.length || (node.parent && blendsInside(node) && startsContext(node))) {
    const target = layerFor(reachOf(node, contentBounds(node)));
    if (target) {
      paintContent(target.layer, node, time, alone);
      for (const svgFilter of svgFilters) target.canvas = applySvgFilter(target.canvas, svgFilter, { left: target.left, top: target.top, width: target.canvas.width, height: target.canvas.height, box: node.box });
      if (masked) applyMask(target, node);
      if (filter) context.filter = filter;
      context.globalAlpha = Math.min(1, opacity);
      context.globalCompositeOperation = blend as "source-over";
      context.drawImage(target.canvas, target.left, target.top);
    }
  } else paintContent(context, node, time, alone);
};

export const holdsDepth = (node: StageNode): boolean => node.css.transformStyle === "preserve-3d" && [...node.nodes].some((child) => child.css.display !== "none" && (hasDepth(child) || holdsDepth(child)));

export const paintNode = (context: SKRSContext2D, node: StageNode, time: number): void => {
  if (!isShown(node, time) || effectsOf(node).opacity <= 0) return;
  if (hasDepth(node) || holdsDepth(node)) return paintSpace(context, node, time);
  if (node.css.backfaceVisibility === "hidden") {
    const [a, b, c, d] = matrixOf(node);
    if (a * d - b * c < 0 && node.parts.scaleX * node.parts.scaleY >= 0) return;
  }
  context.save();
  context.transform(...matrixOf(node));
  paintFlat(context, node, time);
  context.restore();
};
